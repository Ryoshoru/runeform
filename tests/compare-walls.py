"""Time real browser workers on two local Pages builds with profile-tools.py captures."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import shutil
import statistics
from tempfile import TemporaryDirectory
import threading

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


# Count completed helper messages so a silent sequential fallback fails this test.
bootstrap = """
globalThis.Worker = class extends Worker {
  constructor(...args) {
    super(...args);
    this.addEventListener('message', () => postMessage({probe:true}));
  }
};
await import('./work.js');
postMessage({ready:true});
"""

pair = """async ([model, reverse, loaded]) => {
  const data = {...dragon, wall:0.7, target:0.7, detail:0, levels:1, fix:true, reinforce:true, reuseDetail:false};
  if (model === 'player') Object.assign(data, {parts:player.parts, length:40, hideMarkers:player.hideMarkers});
  const results = {}, row = {};
  for (const dir of reverse ? ['new','old'] : ['old','new']) {
    const w = new Worker('./'+dir+'/test.js', {type:'module'});
    let count = 0;
    const call = request => new Promise((resolve,reject) => {
      w.onerror = e => reject(Error(e.message));
      w.onmessage = ({data}) => {
        if (data.probe) count++;
        else if (data.error) reject(Error(data.error));
        else resolve(data);
      };
      if (request) w.postMessage(request);
    });
    await call();
    let request = data;
    if (loaded) {
      await call({...data, levels:0});
      request = {...data, parts:undefined, visibility:data.parts.map(p => p.visible)};
      count = 0;
    }
    const start = performance.now();
    const mesh = await call(request);
    const mid = performance.now(), prepare = count;
    const {diagnostic:d} = await call({scan:'walls', target:0.7});
    const end = performance.now();
    w.terminate();
    row[dir] = [Math.round(mid-start), Math.round(end-mid), prepare, count-prepare, mesh.faces.length/3];
    results[dir] = [mesh.verts,mesh.faces,mesh.colors,d.values,d.colors,d.thin,d.thinArea,d.unknown];
  }
  for (const [i,a] of results.old.entries()) {
    const b = results.new[i];
    if (ArrayBuffer.isView(a)) {
      if (a.constructor !== b.constructor || a.byteLength !== b.byteLength) throw Error('type or shape '+i);
      const x = new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
      const y = new Uint8Array(b.buffer,b.byteOffset,b.byteLength);
      if (!x.every((v,k) => v === y[k])) throw Error('different buffer '+i);
    } else if (!Object.is(a,b)) throw Error('different number '+i);
  }
  if (!row.new[2] || !row.new[3]) throw Error('missing helper replies '+JSON.stringify(row));
  return row;
}"""

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("baseline", type=Path, help="Previous build's site/ directory")
parser.add_argument("captures", type=Path, help="Directory with dragon.json and optionally player.json")
parser.add_argument("--rounds", type=int, default=5)
parser.add_argument("--switch", action="store_true", help="Load unsmoothed first, then time the change to 4×")
args = parser.parse_args()
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    # Serve worker assets only. Private inputs stay outside the server root.
    for name, folder in (("old", args.baseline), ("new", Path("site"))):
        target = Path(tmp) / name
        target.mkdir()
        for asset in ("work.js", "wallWorker.js", "manifold.wasm"):
            if (folder / asset).exists():
                shutil.copy(folder / asset, target)
        (target / "test.js").write_text(bootstrap)
    (Path(tmp) / "index.html").write_text("<title>Benchmark</title>")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=tmp)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        print("Chromium", browser.version, "logical cores", page.evaluate("navigator.hardwareConcurrency"))
        rows = {"dragon": []}
        if (args.captures / "player.json").exists():
            rows["player"] = []
        for model in rows:
            text = (args.captures / f"{model}.json").read_text(encoding="utf-8")
            page.evaluate("""([model,json]) => {
              window[model] = JSON.parse(json,(k,v) => v?.__type ? new globalThis[v.__type](v.data) : v);
            }""", [model, text])
        print("Preparation ms, scan ms, preparation replies, scan replies, faces")
        for i in range(args.rounds):
            for model, runs in rows.items():
                runs.append(page.evaluate(pair, [model, i % 2, args.switch]))
                print(i + 1, model, runs[-1], flush=True)
        for model, runs in rows.items():
            for side in ("old", "new"):
                print(model, side, "medians", [statistics.median(r[side][i] for r in runs) for i in range(2)])
        browser.close()
        server.shutdown()
