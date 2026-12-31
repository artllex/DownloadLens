const assert = require("node:assert/strict");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 340, height: 600 } });
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    await page.addInitScript(() => {
      window.saved = {
        language: "en", lastDestination: "D:\\Reports\\report.pdf",
        lastDestinationStatus: "legacy", lastActivity: { stage: "matched" }
      };
      window.browser = {
        i18n: { getUILanguage: () => "pl-PL" },
        storage: {
          local: { get: async defaults => ({ ...defaults, ...window.saved }) },
          onChanged: { addListener: fn => { window.notifyStorage = fn; } }
        },
        runtime: { sendMessage: async message => {
          window.action = message.type;
          return { ok: false };
        } }
      };
    });
    await page.goto(pathToFileURL(join(__dirname, "../firefox-extension/popup.html")).href);
    const warning = page.locator("#warning");
    const reveal = page.locator("#reveal");
    assert.match(await warning.innerText(), /Update DownloadLens Support to 1\.2\.7/);
    assert.match(await reveal.innerText(), /Show latest/);
    await reveal.click();
    assert.equal(await page.evaluate(() => window.action), "reveal-latest");
    assert.equal(await page.locator("#status").innerText(), "The folder could not be opened.");
    for (const [status, shown] of [
      ["unconfirmed", "nie potwierdził"], ["unavailable", "Nie udało się przekazać"],
      ["moved", ""], ["unchanged", ""]
    ]) {
      await page.evaluate(stage => {
        window.saved.language = "auto";
        window.saved.lastDestinationStatus = stage;
        window.notifyStorage({ lastDestinationStatus: { newValue: stage } }, "local");
      }, status);
      assert.equal(await warning.isVisible(), !!shown);
      assert.ok((await warning.textContent()).includes(shown));
      assert.equal(await reveal.isEnabled(), true);
      assert.match(await reveal.innerText(), /Pokaż ostatni plik/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.evaluate(() => {
      window.saved = {};
      window.notifyStorage({ lastDestination: {} }, "local");
    });
    assert.equal(await warning.isVisible(), false);
    assert.equal(await reveal.isEnabled(), false);
    assert.deepEqual(errors, []);
    console.log("Popup sync warnings, reveal, language change and revocation PASS");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
