import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {join} from 'node:path';
import {validate} from './lesson.mjs';

// The generated program runs only in a dedicated worker, never in Node or the page.
function setup(THREE, canvas, overlay, duration, program) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true, preserveDrawingBuffer:true});
  renderer.setSize(1280,720,false);
  const ctx=overlay.getContext('2d');
  const draw=program(THREE,renderer,ctx,duration);
  self.onmessage=({data})=>{
    draw(data.t,data.mode);
    self.postMessage('done');
  };
  self.postMessage('ready');
}

async function boot() {
  const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
  const expand=async s=>new Response(new Blob([decode(s)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const url=s=>URL.createObjectURL(new Blob([s],{type:'text/javascript'}));
  const {core,module,setup,lesson}=JSON.parse(await expand(document.querySelector('#payload').textContent));
  const {title,seconds,controls,source}=lesson;
  document.title=title;
  const moduleURL=s=>'data:text/javascript;charset=utf-8,'+encodeURIComponent(s);
  const coreURL=moduleURL(await expand(core));
  const libURL=moduleURL((await expand(module)).replaceAll("'./three.core.js'",JSON.stringify(coreURL)));
  const worker=new Worker(url(setup+
    '\nself.onmessage=async({data})=>setup(await import('+JSON.stringify(libURL)+'),data.canvas,data.overlay,'+seconds+
    ',function(THREE,renderer,ctx,duration){\n'+source+'\nreturn draw;});'));
  const [canvas,overlay]=Array.from(document.querySelectorAll('canvas'),c=>c.transferControlToOffscreen());
  const bar=document.querySelector('nav'),seek=document.querySelector('input'),play=document.querySelector('button');
  const video=location.search==='?video=1';
  if(video) bar.hidden=true;
  seek.max=seconds;
  let mode=0,t=0,playing=false,last,resolve,reject,alarm;
  function fail(message) {
    clearTimeout(alarm);
    worker.terminate();
    window.failure=message;
    document.querySelector('output').textContent=message;
    reject?.(Error(message));
  }
  const wait=()=>new Promise((ok,no)=>{
    resolve=ok; reject=no;
    alarm=setTimeout(()=>fail('描画タイムアウト'),10000);
  });
  worker.onerror=e=>fail(e.message || 'Three.js error');
  worker.onmessage=({data})=>{
    if(data==='ready'||data==='done') {clearTimeout(alarm);resolve();}
  };
  const ready=wait();
  worker.postMessage({canvas,overlay},[canvas,overlay]);
  await ready;
  let chain=Promise.resolve();
  const frame=time=>chain=chain.then(async()=>{
    t=Math.min(seconds,Math.max(0,time));
    seek.value=t;
    const done=wait();
    worker.postMessage({t,mode});
    await done;
    await new Promise(requestAnimationFrame);
  });
  function pause(){ playing=false; play.textContent='再生'; }
  async function tick(now){
    if(!playing) return;
    const next=t+(now-last)/1000;
    last=now;
    await frame(next);
    if(t>=seconds) pause();
    if(playing) requestAnimationFrame(tick);
  }
  play.onclick=()=>{
    if(playing) return pause();
    if(t>=seconds) t=0;
    playing=true; last=performance.now(); play.textContent='停止'; requestAnimationFrame(tick);
  };
  seek.onchange=()=>{pause();frame(Number(seek.value))};
  const buttons=controls.map((label,i)=>{
    const b=document.createElement('button');
    b.textContent=label;
    b.setAttribute('aria-pressed',String(i===0));
    b.onclick=()=>{
      mode=i;
      buttons.forEach((btn,j)=>btn.setAttribute('aria-pressed',String(j===i)));
      frame(t);
    };
    bar.append(b);
    return b;
  });
  await frame(0);
  window.renderFrame=frame;
  window.durationSeconds=seconds;
  window.ready=true;
}

export function bundle(dir,lesson) {
  validate(lesson);
  const read=name=>readFileSync(join(dir,name),'utf8');
  const compress=name=>gzipSync(read('build/'+name),{level:9}).toString('base64');
  const payload=gzipSync(JSON.stringify({lesson,setup:setup.toString(),
    core:compress('three.core.js'),module:compress('three.module.js')})).toString('base64');
  return `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data: blob:; worker-src blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<!--${read('LICENSE')}-->
<style>
body{margin:0;background:#08111f;color:#fff;font:16px system-ui}
main{position:relative;aspect-ratio:16/9}canvas{position:absolute;width:100%;height:100%}
nav:not([hidden]){display:flex;gap:8px;flex-wrap:wrap;padding:12px}input{flex:1;accent-color:#69e2cd}
button{background:#18283e;border:1px solid #536985;color:white;padding:9px 14px;border-radius:6px;cursor:pointer}
button[aria-pressed=true]{background:#80ead7;color:#0c2131}output{position:absolute;top:0;color:#fff;background:#821}
</style><main><canvas width="1280" height="720"></canvas><canvas width="1280" height="720"></canvas></main>
<nav><button>再生</button><input aria-label="再生位置" type="range" min="0" step=".1" value="0"></nav><output></output>
<script type="application/octet-stream" id="payload">${payload}</script>
<script>(${boot.toString()})().catch(e=>{window.failure=e.message;document.querySelector('output').textContent=e.message})</script></html>`;
}
