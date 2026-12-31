"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const code = fs.readFileSync(path.join(__dirname, "../support/firefox/download-router-sync.sys.mjs"), "utf8");
const source = "C:\\Downloads\\test.txt", destination = "D:\\Pliki\\test.txt";
const now = Date.now();
const http = "https://example.org/file";
const req = {source, destination, startTime:now, sourceUrl:http, syncVersion:2, queuedAt:now, modifiedMs:now, fileSize:10};
function item(url = http, startTime = now, target = source) {
  return {source:{url}, startTime:new Date(startTime), stopped:true, succeeded:true,
    target:{path:target, size:10, async refresh(){this.exists = this.path === destination;}},
    _notifyChange(){this.notified = true;}};
}
function fixture(rows, exists = false) {
  const stat = {size:10, lastModified:now, type:"regular"};
  const history=[], writes=[];
  const files = {path:source};
  const paths = {createNiceUniqueFile:()=>files};
  const list = {getAll:async()=>rows,addView(v){this.view=v;}};
  const Downloads = {getList:async()=>list};
  const DownloadHistory = {async addDownloadToHistory(d){history.push(d.target.path);},async updateMetaData(){}};
  const sandbox = {URL,console,TextEncoder,PathUtils:{join:path.win32.join},IOUtils:{
    exists:async()=>exists,stat:async()=>stat,makeDirectory:async()=>{},writeJSON:async(_,v)=>writes.push(v)},
    ChromeUtils:{importESModule:()=>({Downloads,DownloadHistory,DownloadPaths:paths})}};
  const api=vm.runInNewContext(code.replaceAll("export ","")+"\n({synchronize,captureOriginalNames})",sandbox);
  return {...api,history,stat,list,paths,writes};
}

(async()=>{
  for (const url of [http,"https://cdn.example.org/file?a=1&b=2","blob:https://example.org/id","data:text/plain,sensitive"]) {
    const row=item(url);
    const f=fixture([row]);
    const r={...req,sourceUrl:url.startsWith("https:")?url:""};
    assert.ok((await f.synchronize(r)).applied);
    assert.ok(row.notified);
    assert.equal(row.target.path,destination);
    assert.deepEqual(f.history,[destination]);
    assert.ok((await f.synchronize(r)).applied,"retry after an interrupted acknowledgment");
  }
  for(const [rows,overrides,exists] of [
    [[item()], {sourceUrl:""}], [[item("file:///C:/Documents/test.txt")],{sourceUrl:""}],
    [[item("data:text/plain,x")],{sourceUrl:"data:text/plain,x"}],
    [[item(),item()],{}], [[item()],{isPrivate:true}], [[item()],{sourceUrl:"https://other.example/"}],
    [[item()],{startTime:now+1}], [[item()],{fileSize:5}], [[item()],{modifiedMs:now+1000}],
    [[item()],{destination:"D:\\..\\x.txt"}], [[item()],{destination:"D:\\x.txt:other"}],
    [[item()],{},true],[[item(),item(http,now+1,destination)],{}],
    [[{...item(),stopped:false}],{}], [[{...item(),succeeded:false}],{}],
    [[{...item(),source:{url:http,isPrivate:true}}],{}],
  ]){
    const f=fixture(rows,exists);
    await assert.rejects(f.synchronize({...req,...overrides}));
    assert.equal(rows[0].target.path,source);
    assert.equal(rows[0].notified,undefined);
    assert.equal(f.history.length,0);
  }
  const earlier=item(),later=item(http,now+1);
  const retry=fixture([earlier,later],true);
  await retry.synchronize(req);
  assert.equal(earlier.target.path,destination);
  assert.equal(later.target.path,source);
  assert.deepEqual(retry.history,[],"older download must not overwrite newer history for same URL");

  const changed=item();
  const race=fixture([changed]);
  changed.target.refresh=async function(){this.exists=true;race.stat.lastModified+=1234;};
  await assert.rejects(race.synchronize(req));
  assert.equal(changed.target.path,source);
  assert.equal(changed.notified,undefined);

  const legacy=fixture([item("blob:https://example.org/id")]);
  await legacy.synchronize({source,destination,startTime:now,sourceUrl:""});
  const names=fixture([]);
  names.captureOriginalNames("C:\\queue");
  await new Promise(resolve=>setImmediate(resolve));
  for (const url of ["blob:https://example.org/id","data:text/plain,private-content"]) {
    names.paths.createNiceUniqueFile({leafName:"original.txt"});
    names.list.view.onDownloadAdded(item(url));
  }
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(names.writes.at(-1).length,2);
  assert.ok(names.writes.flat().every(r=>r.sourceUrl==="" && r.name==="original.txt"));
  console.log("Location sync PASS: HTTPS, blob/data, legacy, privacy, retries, conflicts and changed destinations");
})().catch(err=>{console.error(err);process.exitCode=1;});
