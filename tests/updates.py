"""Run python tests/updates.py to exercise a cached mobile upgrade without game downloads."""

import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        # Deployments can occur within the same second in this fixture.
        del self.headers["If-Modified-Since"]
        super().do_GET()


def deploy(root, version, html_version=None):
    worker = (Path("browser/offline.js").read_text()
              .replace("__BUILD__", version).replace("__HASH__", version)
              .replace("__FILES__", '["index.html", "app.js", "work.js", "wallWorker.js"]'))
    (root / "offline.js").write_text(worker)
    (root / "work.js").write_text(version)
    (root / "wallWorker.js").write_text(version)
    (root / "app.js").write_text(Path("ui/appUpdates.js").read_text() +
                                  "\nappUpdates(id => document.getElementById(id));")
    (root / "index.html").write_text(f"""
        <meta name="viewport" content="width=device-width">
        <meta name="runeform-build" content="{html_version or version}">
        <button id="settingsButton">Settings</button>
        <p id="appBuild"></p><button id="checkUpdate" hidden>Check for updates</button>
        <p id="updateStatus"></p><p id="offlineStatus"></p>
        <input id="draft"><script type="module" src="./app.js"></script>
    """)


def exercise(context, root, url):
    def version(tab):
        return tab.evaluate("""async () => [
            document.querySelector('#appBuild').textContent,
            await (await fetch('./work.js')).text(),
            await (await fetch('./wallWorker.js')).text()
        ]""")

    first = context.new_page()
    first.goto(url)
    first.get_by_text("Up to date.", exact=True).wait_for()
    assert version(first) == ["Runeform one", "one", "one"]
    first.fill("#draft", "unsaved")
    button = first.locator("#checkUpdate")
    deploy(root, "two", html_version="one")
    button.tap()
    first.get_by_text("Could not check", exact=False).wait_for()
    assert version(first) == ["Runeform one", "one", "one"]
    deploy(root, "three")
    button.tap()
    first.get_by_text("Reload to update", exact=True).wait_for()
    assert first.locator("#settingsButton.updateReady").count() == 1
    assert version(first) == ["Runeform one", "one", "one"]
    second = context.new_page()
    second.goto(url)
    assert version(second) == ["Runeform three", "three", "three"]
    first.once("dialog", lambda dialog: dialog.dismiss())
    button.tap()
    assert first.input_value("#draft") == "unsaved"
    context.set_offline(True)
    first.once("dialog", lambda dialog: dialog.accept())
    with first.expect_navigation():
        button.tap()
    assert version(first) == ["Runeform three", "three", "three"]


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(tmp) / "runeform"
        root.mkdir()
        deploy(root, "one")
        handler = partial(Handler, directory=tmp)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            try:
                exercise(browser.new_context(is_mobile=True, has_touch=True,
                                             viewport={"width": 360, "height": 800}),
                         root, f"http://127.0.0.1:{server.server_port}/runeform/")
                print("Cached upgrade checks passed")
            finally:
                browser.close()
                server.shutdown()
