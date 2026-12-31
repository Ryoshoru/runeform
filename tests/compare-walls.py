"""Time real browser workers on local Pages builds with profile-tools.py captures."""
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
let workers=0, sent=0, bytes=0;
globalThis.Worker = class extends Worker {
  postMessage(message, ...rest) {
    sent++;
    for (const array of [...Object.values(message.job), ...Object.values(message.tree)])
      if (ArrayBuffer.isView(array)) bytes += array.byteLength;
    super.postMessage(message, ...rest);
  }
  constructor(...args) {
    super(...args);
    workers++;
    this.addEventListener('message', () => postMessage({probe:true,workers,sent,bytes}));
  }
};
await import('./work.js');
postMessage({ready:true});
"""

pair = """async ([model, order, loaded, solid, size, prepareOnly]) => {
  const data = {...dragon, wall:0.7, target:0.7, detail:0, levels:1, fix:true, reinforce:true, reuseDetail:false};
  if (model === 'player') Object.assign(data, {parts:player.parts, length:size, hideMarkers:player.hideMarkers});
  if (solid) Object.assign(data, {wall:0.5, target:0.5, fix:false, reinforce:false});
  const results = {}, row = {};
  for (const dir of order) {
    const w = new Worker('./'+dir+'/test.js', {type:'module'});
    let count = 0, stats = {};
    const call = request => new Promise((resolve,reject) => {
      w.onerror = e => reject(Error(e.message));
      w.onmessage = ({data}) => {
        if (data.probe) { count++; stats=data; }
        else if (data.error) reject(Error(data.error));
        else resolve(data);
      };
      if (request) w.postMessage(request);
    });
    await call();
    let request = data;
    const before = performance.now();
    if (loaded) {
      await call({...data, levels:0});
      request = {...data, parts:undefined, visibility:data.parts.map(p => p.visible)};
      count = 0;
    }
    const start = performance.now(), initialBytes = stats.bytes || 0, initialSent = stats.sent || 0;
    const mesh = await call(request);
    const mid = performance.now(), prepare = count;
    const payload = (stats.bytes || 0) - initialBytes;
    if (prepareOnly) {
      if (solid && count) throw Error('Unexpected wall work in Solid');
      if (!solid && dir==='new' && (!prepare || stats.sent-initialSent!==count))
        throw Error('Missing preparation helper replies');
      w.terminate();
      row[dir] = [Math.round(mid-start), Math.round(start-before), mesh.faces.length/3, payload];
      results[dir] = [mesh.verts,mesh.faces,mesh.colors];
      continue;
    }
    const {diagnostic:d} = await call({scan:'walls', target:data.target});
    const end = performance.now();
    const cachedReplies = count-prepare;
    // A changed target must go through the full helper path even if the
    // original overlay was served from the verified reinforcement report.
    const {diagnostic:fresh} = await call({scan:'walls', target:data.target + 0.01});
    const rerun = performance.now();
    if (dir==='new' && ((solid ? prepare!==0 : !prepare) || count===prepare+cachedReplies || stats.sent-initialSent!==count))
      throw Error('missing helper replies '+JSON.stringify(stats));
    w.terminate();
    row[dir] = [
      Math.round(mid-start), Math.round(end-mid), prepare, cachedReplies,
      mesh.faces.length/3, payload, stats.workers||0, Math.round(rerun-end), Math.round(start-before)
    ];
    results[dir] = [
      mesh.verts,mesh.faces,mesh.colors,d.values,d.colors,d.thin,d.thinArea,d.unknown,
      fresh.values,fresh.colors,fresh.thin,fresh.thinArea,fresh.unknown
    ];
  }
  for (const side of order.filter(s => s!=="old")) for (const [i,a] of results.old.entries()) {
    const b = results[side][i];
    if (ArrayBuffer.isView(a)) {
      if (a.constructor !== b.constructor || a.byteLength !== b.byteLength) throw Error('type or shape '+i);
      const x = new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
      const y = new Uint8Array(b.buffer,b.byteOffset,b.byteLength);
      if (!x.every((v,k) => v === y[k])) throw Error('different buffer '+i);
    } else if (!Object.is(a,b)) throw Error('different number '+i);
  }
  return row;
}"""

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("baseline", type=Path, help="Previous build's site/ directory")
parser.add_argument("captures", type=Path, help="Directory with dragon.json and optionally player.json")
parser.add_argument("--parallel", type=Path, help="Also compare the original parallel build")
parser.add_argument("--only", choices=["dragon","player"])
parser.add_argument("--solid", action="store_true", help="Use SLA Solid as a control without reinforcement")
parser.add_argument("--player-mm", type=float, default=40, help="Longest extent for the equipped player")
parser.add_argument("--prepare-only", action="store_true", help="Skip both diagnostic requests")
parser.add_argument("--rounds", type=int, default=5)
parser.add_argument("--switch", action="store_true", help="Load unsmoothed first, then time the change to 4×")
args = parser.parse_args()
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    # Serve worker assets only. Private inputs stay outside the server root.
    builds = {"old": args.baseline, "new": Path("site")}
    if args.parallel:
        builds["parallel"] = args.parallel
    for name, folder in builds.items():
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
        if args.only:
            rows = {args.only: rows[args.only]}
        if args.prepare_only:
            print("Preparation ms, initial load ms, faces, input bytes")
        else:
            print("Preparation ms, overlay ms, preparation replies, overlay replies, faces, "
                  "input bytes, helpers, fresh scan ms, initial load ms")
        for i in range(args.rounds):
            for model, runs in rows.items():
                order = list(builds)
                if len(order) == 3:
                    pos = i % 3
                    order = order[pos:] + order[:pos]
                if i % 2:
                    order.reverse()
                options = [model, order, args.switch, args.solid, args.player_mm, args.prepare_only]
                runs.append(page.evaluate(pair, options))
                print(i + 1, model, runs[-1], flush=True)
        for model, runs in rows.items():
            for side in builds:
                columns = (0, 1) if args.prepare_only else (0, 1, 7, 8)
                print(model, side, "medians", [statistics.median(r[side][i] for r in runs) for i in columns])
        browser.close()
        server.shutdown()
