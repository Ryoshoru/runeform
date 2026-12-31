"""Time real mesh-worker operations on the default RS3 dragon. Use a fresh local build."""
import argparse
import os
from pathlib import Path
from pages import Session, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://127.0.0.1:8080/")
parser.add_argument("--capture", type=Path, help="Write local comparison fixtures and exit.")
parser.add_argument("--player", type=Path, help="Optional single-player project for --capture.")
args = parser.parse_args()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                                 args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
    page = browser.new_page()
    session = Session(page, Path.cwd(), {})
    page.add_init_script("""
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function(data, ...rest) {
          if (data.preset && data.parts && (!window.recipe || window.recordNext)) window.recipe = structuredClone(data);
          return send.call(this, data, ...rest);
        };
    """)
    page.goto(args.url, wait_until='domcontentloaded')
    session.ready()
    print("Snapshot", session.find("#source").input_value(), flush=True)
    if args.capture:
        args.capture.mkdir(parents=True, exist_ok=True)

        def save(name):
            encoded = page.evaluate("""() => JSON.stringify(window.recipe, (_, value) =>
              ArrayBuffer.isView(value) ? {__type:value.constructor.name, data:Array.from(value)} : value)""")
            (args.capture / (name + ".json")).write_text(encoded, encoding="utf-8")

        save("raw")
        page.evaluate("window.recordNext = true")
        session.click("#presets [value=sla]")
        session.find("#texturePitch").select_option("0.4")
        session.ready()
        save("dragon")
        if args.player:
            session.find("#projects").click()
            session.find("#studio input[type=file]").set_input_files(args.player)
            session.find("#studio").wait_for(state="hidden", timeout=120000)
            session.ready()
            session.find("#levels").select_option("0")
            session.ready()
            save("player")
        browser.close()
        raise SystemExit(0)

    page.on("console", lambda m: print(m.text, flush=True) if m.text.startswith("timing ") else None)
    page.evaluate("""async () => {
      const w = new Worker(new URL('./work.js',location.href), {type:'module'});
      async function run(label, data) {
        const start = performance.now();
        const response = await new Promise((resolve,reject)=>{
          w.onmessage = e => resolve(e.data);
          w.onerror = reject;
          w.postMessage(data);
        });
        console.log('timing '+label+' '+Math.round(performance.now()-start)+' ms '+
          (response.error || (response.faces ? response.faces.length/3+' triangles' : '')));
        return !response.error;
      }
      const rows = [...document.querySelectorAll('#parts .partSelect:enabled')];
      if (rows.length >= 2) {
        const times = [];
        for(let i=0;i<32;i++) {
          const start = performance.now();
          rows[i%rows.length].click();
          times.push(performance.now()-start);
        }
        if(!document.querySelector('.partSelect[aria-pressed=true]')) throw Error('Selection failed');
        console.log('timing selection-cpu-median '+times.sort((a,b)=>a-b)[16].toFixed(2)+' ms');
        document.querySelector('.partSelect[aria-pressed=true]').click();
      }
      const raw = {...window.recipe, limit:0, levels:0, length:120};
      const sla = {...raw,preset:'sla',wall:0.5,target:0.5,bakeEmblems:true};
      const options = {axis:2,t:0.5,type:'keyed',diameter:4,depth:3,clearance:0.18,extra:0.27};
      const base = {shape:'round',surface:'plain',height:4,margin:5,embed:0.2,color:0x555555,connect:true};
      await run('cold-worker',raw);
      for(let repeat=0;repeat<3;repeat++) {
        await run('original',raw);
        const mask=raw.parts.map(p=>p.visible);
        await run('hide',{...raw,parts:undefined,visibility:mask.map((v,i)=>i===mask.length-1 ? false : v)});
        await run('restore',{...raw,parts:undefined,visibility:mask});
        await run('repair',{...raw,preset:'clean'});
        await run('palette',{recolor:true,limit:4,threshold:0,protectedColors:[]});
        await run('sla',sla);
        for(const scan of ['resin','walls','tips','original','deviation','crossings'])
          await run('scan-'+scan,{scan,target:0.5});
        await run('compare',{compare:true});
        await run('3mf',{format:'3mf',mode:'full'});
        await run('stl',{format:'stl',mode:'mono'});
        await run('pieces',{review:true});
        await run('manual-split',{action:'start',plan:0,options});
        if(await run('auto-split',{action:'start',plan:0,options:{...options,axis:null}})) {
          await run('fit-test',{plan:0,action:'test'});
          await run('split-stl',{format:'stl',mode:'mono',planExport:0});
        }
        await run('hollow',{...sla,hollow:{wall:2,diameter:3,axis:'z',vent:false}});
        await run('reinforced',{...sla,wall:0.7,target:0.7,fix:true,reinforce:true});
        await run('fdm-balanced',{...sla,preset:'solid',nozzle:0.4,target:0.45,fix:true,reinforce:true});
        for (const smoothMethod of ['pn','loop','taubin'])
          await run('sla-'+smoothMethod,{...sla,smoothMethod,levels:1});
        await run('sla-reset',sla);
        await run('base',{...sla,parts:undefined,reuseBase:true,base});
        await run('enter-move',{editTerrain:'position'});
        await run('enter-sculpt',{editTerrain:true});
        await run('rock',{...sla,parts:undefined,reuseBase:true,base:{...base,surface:'rock',wrap:true}});
      }
      w.terminate();
    }""")
    browser.close()
