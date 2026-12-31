"""Measure work submitted during orbit, joint drags and sculpting. Local test only."""
import os
import sys
import time
from pathlib import Path
from pages import Session, sync_playwright, require

out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                                 args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
    page = browser.new_page(viewport={"width": 1240, "height": 830})
    session = Session(page, out, {})
    find = session.find
    page.add_init_script("""
        const gl = WebGL2RenderingContext.prototype;
        const stats = window.counts = {depth:0, draws:0, uploaded:0, handles:0};
        const viewport = gl.viewport;
        gl.viewport = function(...args) {
          this.shadow = args[2] === 2048 && args[3] === 2048;
          return viewport.apply(this,args);
        };
        for (const key of ['drawArrays','drawElements','bufferSubData']) {
          const method = gl[key];
          gl[key] = function(...args) {
            if (key === 'bufferSubData')
              stats.uploaded += args[4] ? args[4]*args[2].BYTES_PER_ELEMENT : args[2].byteLength;
            else { stats.draws++; if (this.shadow) stats.depth++; }
            return method.apply(this,args);
          };
        }
        new MutationObserver(list=>{
          for (const m of list) if (m.target.classList.contains('ikDot')) stats.handles++;
        }).observe(document,{subtree:true,attributes:true,attributeFilter:['class','hidden','style']});
    """)

    def settle():
        page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))")

    def drag(name, target, x, y, dx, dy):
        box = find(target).first.bounding_box()
        left, top = box["x"] + box["width"] * x, box["y"] + box["height"] * y
        page.mouse.move(left, top)
        page.mouse.down()
        settle()
        page.evaluate("Object.keys(counts).forEach(k=>counts[k]=0)")
        start = time.monotonic()
        page.mouse.move(left+dx, top+dy, steps=14)
        settle()
        count = page.evaluate("window.counts")
        print(name, round((time.monotonic()-start)*1000), count, flush=True)
        page.mouse.up()
        settle()
        session.shot(name)
        require(not session.errors, str(session.errors))

    page.goto(sys.argv[1], wait_until="domcontentloaded")
    session.ready()
    print("Snapshot", find("#source").input_value(), flush=True)
    canvas = "#view canvas"
    drag("orbit", canvas, .44, .45, 80, 14)
    find("#poseStudio").click()
    find(".ikStage:not([inert]) .ikDot.selected").wait_for(timeout=90000)
    drag("pose", ".ikDot.selected", .5, .5, 37, 10)
    page.keyboard.press("Escape")
    find("#studio").wait_for(state="hidden")
    session.ready()
    session.click("#presets [value=sla]")
    find("#base").select_option("round")
    session.ready()
    find("#positionBase").click()
    find("#baseX").wait_for()
    find("#modeSculpt").click()
    find("#focusBase").click()
    drag("terrain", canvas, .34, .53, 65, 38)
    require(find("#terrainUndo").is_enabled(), "No terrain stroke")
    find("#sculptLayer [value=freeform]").click()
    find("#baseBelow").click()
    find("#lockBottom").uncheck()
    drag("freeform", canvas, .46, .5, 78, 20)
    print("Dabs", page.evaluate("()=>{const d=document.querySelector('#view canvas').terrainDraft();return [d.hills.length,d.freeform.length]}"))
    find("#terrainCancel").click()
    browser.close()
