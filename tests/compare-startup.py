"""Measure fresh and repeat visits to two local Pages builds with matching model data."""
import argparse
import hashlib
import os
from pathlib import Path
from statistics import median

from pages import Session, require, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("baseline")
parser.add_argument("candidate")
parser.add_argument("--rounds", default=3, type=int)
args = parser.parse_args()
if args.rounds < 1:
    parser.error("Use at least one pair of visits.")

samples = {}
expected = None
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv("CHROMIUM_PATH"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    builds = [("baseline", args.baseline), ("candidate", args.candidate)]
    for i in range(args.rounds):
        for label, url in (builds if i % 2 == 0 else builds[::-1]):
            context = browser.new_context(viewport={"width": 1000, "height": 750})
            page = context.new_page()
            session = Session(page, Path.cwd(), {})
            page.add_init_script(path=str(Path(__file__).with_name("profile.js")))
            page.add_init_script("""
                const forward = Worker.prototype.postMessage;
                Worker.prototype.postMessage = function(data, ...args) {
                  if (data.parts && data.preset) window.initialParts = data.parts;
                  return forward.call(this, data, ...args);
                };
            """)
            for visit in ("fresh", "reload"):
                page.goto(url, wait_until="domcontentloaded")
                session.ready()
                ready, model = page.evaluate("""() => [
                    performance.now(), window.runeTimings.find(r => r.name === 'cache/model').ms
                ]""")
                parts = page.evaluate("JSON.stringify(window.initialParts)")
                snapshot = session.find("#source").input_value()
                identity = (snapshot, hashlib.sha256(parts.encode()).hexdigest())
                if expected is None:
                    expected = identity
                require(expected == identity, "Snapshot or ordered model data changed")
                samples.setdefault((label, visit), []).append((ready, model))
                print(i + 1, label, visit, snapshot, round(ready), round(model), flush=True)
            context.close()
    browser.close()

print("Median time to export-ready and model response (ms)")
for key, values in samples.items():
    print(*key, *(round(median(column)) for column in zip(*values)))
