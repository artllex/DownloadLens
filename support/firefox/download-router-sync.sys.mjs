// DownloadLens Support - synchronize the live Firefox download and its history.
const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const { DownloadHistory } = ChromeUtils.importESModule("resource://gre/modules/DownloadHistory.sys.mjs");

// The extension intentionally omits the contents of blob: and data: URLs.
// An empty string is never a wildcard for an ordinary web download.
function sourceKey(url) {
  if (typeof url !== "string") return null;
  if (/^(blob|data):/i.test(url)) return "";
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.username || parsed.password ? null : parsed.href;
  } catch { return null; }
}

function validPath(path) {
  return typeof path === "string" && /^[a-z]:\\/i.test(path) &&
    !/[\x00-\x1f:<>"/|?*]/.test(path.slice(2)) &&
    !path.slice(3).split("\\").some(part => !part || /[. ]$/.test(part));
}

function matchesFile(stat, request, size) {
  return stat.type === "regular" && stat.size === size &&
    (request.syncVersion !== 2 || (request.fileSize === stat.size &&
      Math.abs(stat.lastModified - request.modifiedMs) <= 1));
}

export async function synchronize(request) {
  const { source, destination, startTime, sourceUrl } = request;
  if (!validPath(source) || !validPath(destination) ||
      source.toLowerCase() === destination.toLowerCase() ||
      !Number.isSafeInteger(startTime) || startTime <= 0 ||
      typeof sourceUrl !== "string" || request.isPrivate ||
      (request.syncVersion !== undefined && request.syncVersion !== 2) ||
      (request.syncVersion === 2 && (!Number.isSafeInteger(request.fileSize) ||
        !Number.isSafeInteger(request.modifiedMs) || !Number.isSafeInteger(request.queuedAt)))) {
    throw new Error("Invalid download relocation request.");
  }
  const list = await Downloads.getList(Downloads.PUBLIC);
  const all = await list.getAll();
  const from = source.toLowerCase(), to = destination.toLowerCase();
  const matches = all.filter(d =>
    Number(d.startTime) === startTime && d.stopped && d.succeeded && !d.source.isPrivate &&
    [from, to].includes(d.target.path?.toLowerCase()) && sourceKey(d.source.url) === sourceUrl);
  if (matches.length !== 1) throw new Error("No unique completed download in this profile.");
  const download = matches[0];
  if (await IOUtils.exists(source)) {
    // Firefox can immediately reuse the vacated name for a second download.
    // Require evidence of that later download AND the host's destination stamp.
    if (request.syncVersion !== 2 || !all.some(d =>
      !d.source.isPrivate && Number(d.startTime) > startTime &&
      d.target.path?.toLowerCase() === from)) {
      throw new Error("Source still exists without a verified replacement.");
    }
  }
  const stat = await IOUtils.stat(destination);
  if (!matchesFile(stat, request, download.target.size)) throw new Error("Destination does not match downloaded file.");
  const previous = download.target.path;
  download.target.path = destination;
  let latest;
  try {
    await download.target.refresh();
    latest = await list.getAll();
    if (!download.target.exists || download.target.size !== stat.size ||
        !matchesFile(await IOUtils.stat(destination), request, stat.size) ||
        latest.some(d => Number(d.startTime) > startTime && d.succeeded &&
          d.target.path?.toLowerCase() === to)) {
      throw new Error("Destination changed during refresh.");
    }
  } catch (error) {
    download.target.path = previous;
    await download.target.refresh();
    throw error;
  }
  download._notifyChange();
  // Places keeps one destination per URL. A delayed request must not replace a
  // newer entry. Firefox decides which sources can be persisted across sessions.
  const historyURL = download.source.originalUrl || download.source.url;
  if (!latest.some(d => !d.source.isPrivate && Number(d.startTime) > startTime &&
      (d.source.originalUrl || d.source.url) === historyURL)) {
    await DownloadHistory.addDownloadToHistory(download);
    await DownloadHistory.updateMetaData(download);
  }
  return { source, destination, startTime, applied: true };
}

let timer = null;
let namesStarted = false;
// Capture the sanitized name before Firefox resolves collisions in Downloads.
// Keep private/unmatched captures in memory only; persist public download identity.
export function captureOriginalNames(queue) {
  if (namesStarted) return;
  const { DownloadPaths } = ChromeUtils.importESModule("resource://gre/modules/DownloadPaths.sys.mjs");
  const original = DownloadPaths.createNiceUniqueFile;
  const captures = new Map();
  const records = [];
  let writes = Promise.resolve();
  DownloadPaths.createNiceUniqueFile = function(template) {
    const name = template.leafName;
    const file = original.apply(this, arguments);
    try {
      captures.set(file.path.toLowerCase(), { name, at: Date.now() });
      for (const [key, value] of captures) {
        if (Date.now() - value.at > 60000 || captures.size > 512) captures.delete(key);
      }
    } catch (error) { console.error(error); }
    return file;
  };
  namesStarted = true;
  Downloads.getList(Downloads.PUBLIC).then(list => list.addView({
    onDownloadAdded(download) {
      const key = download.target.path.toLowerCase();
      const captured = captures.get(key);
      if (!captured || download.source.isPrivate || Math.abs(Number(download.startTime) - captured.at) > 60000) return;
      captures.delete(key);
      const sourceUrl = sourceKey(download.source.url);
      if (sourceUrl === null) return;
      records.push({ source: download.target.path, startTime: Number(download.startTime), sourceUrl, name: captured.name });
      if (records.length > 512) records.shift();
      const snapshot = records.slice();
      writes = writes.catch(() => {}).then(async () => {
        await IOUtils.makeDirectory(queue, {createAncestors: true});
        await IOUtils.writeJSON(PathUtils.join(queue, "original-names.json"), snapshot, {tmpPath: PathUtils.join(queue, "original-names.tmp")});
      });
      writes.catch(console.error);
    }
  })).catch(console.error);
}

export function start() {
  if (timer) return;
  const local = Cc["@mozilla.org/process/environment;1"].getService(Ci.nsIEnvironment).get("LOCALAPPDATA");
  const queue = PathUtils.join(local, "Programs", "ChatGPTFolderLauncher", "sync-requests");
  try { captureOriginalNames(queue); } catch (error) { console.error(error); }
  let busy = false;
  const attempted = new Map();
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      if (!(await IOUtils.exists(queue))) return;
      const children = await IOUtils.getChildren(queue);
      const present = new Set(children);
      for (const path of attempted.keys()) if (!present.has(path)) attempted.delete(path);
      for (const path of children) {
        const name = PathUtils.filename(path);
        if (!/^[a-f0-9]{32}(?:\.ack)?\.json$/.test(name)) continue;
        if (Date.now() < (attempted.get(path) || 0)) continue;
        attempted.set(path, Date.now() + 10000);
        try {
          const stat = await IOUtils.stat(path);
          if (name.endsWith(".ack.json")) {
            if (Date.now() - stat.lastModified > 60000) await IOUtils.remove(path);
            continue;
          }
          if (stat.size > 256 * 1024) continue;
          const request = await IOUtils.readJSON(path);
          // Unmatched requests can belong to another profile. Never consume them.
          const created = request.syncVersion === 2 ? request.queuedAt : request.startTime;
          if (!Number.isFinite(created) || Date.now() - created > 86400000) {
            attempted.set(path, Infinity);
            continue;
          }
          if (request.syncVersion === 2 && Math.abs(Date.now() - created) < 4000) {
            attempted.set(path, Date.now() + 500);
          }
          const result = await synchronize(request);
          if (request.syncVersion === 2) {
            const ack = path.slice(0, -5) + ".ack.json";
            await IOUtils.writeJSON(ack, { applied: true }, { tmpPath: ack + ".tmp" });
          }
          await IOUtils.writeJSON(PathUtils.join(queue, "last-result.json"), result).catch(error => console.debug(error));
          await IOUtils.remove(path);
          attempted.delete(path);
        } catch (error) { console.debug("Download Router location sync:", String(error)); }
      }
    } finally { busy = false; }
  }
  timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  timer.initWithCallback(() => poll().catch(console.error), 1000, Ci.nsITimer.TYPE_REPEATING_SLACK);
  Services.obs.addObserver({observe() {timer.cancel();}}, "quit-application");
}
