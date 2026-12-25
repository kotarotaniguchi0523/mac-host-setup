import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Chrome DevTools Protocol over inherited pipes only. No debug port or user profile.
function protocol(browser) {
  let id=0, buffer='';
  const pending=new Map();
  browser.stdio[4].setEncoding('utf8').on('data',chunk=>{
    const messages=(buffer+chunk).split('\0');
    buffer=messages.pop();
    for(const message of messages) {
      const reply=JSON.parse(message);
      pending.get(reply.id)?.(reply);
    }
  });
  return (method,params={},sessionId)=>new Promise((resolve,reject)=>{
    const key=++id;
    const timer=setTimeout(()=>{pending.delete(key); reject(Error('Chrome timeout: '+method))},20000);
    pending.set(key,reply=>{
      clearTimeout(timer);
      pending.delete(key);
      if(reply.error) reject(Error(reply.error.message));
      else resolve(reply.result);
    });
    browser.stdio[3].write(JSON.stringify({id:key,method,params,sessionId})+'\0');
  });
}

export const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function render(dir, output) {
  const profile=mkdtempSync(join(tmpdir(),'review-lab-'));
  const url=pathToFileURL(join(dir,'lesson.html')).href;
  const browser=spawn(chrome,
    ['--headless','--no-first-run','--disable-background-networking','--remote-debugging-pipe',
     '--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
  const send=protocol(browser);
  let encoder;
  try {
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
    const call=(method,params)=>send(method,params,sessionId);
    await call('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:url+'?video=1'});
    const evaluate=async expression=>{
      const reply=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(reply.exceptionDetails) throw Error(reply.exceptionDetails.text);
      return reply.result.value;
    };
    let duration;
    for(let i=0;i<150 && !duration;i++) {
      await delay(100);
      duration=await evaluate('window.failure || (window.ready && window.durationSeconds)');
    }
    if(typeof duration==="string") throw Error(duration);
    if(!duration) throw Error('Player failed to load. Check Chrome and WebGL 2.');
    const modes=await evaluate('document.querySelectorAll("nav button").length - 1');
    for(let i=modes-1;i>=0;i--) {
      await evaluate('document.querySelectorAll("nav button")['+(i+1)+'].click()');
      await evaluate('window.renderFrame('+duration/2+')');
    }
    const fps=24;
    encoder=spawn('ffmpeg',['-loglevel','error','-f','image2pipe','-framerate',String(fps),
      '-vcodec','mjpeg','-i','pipe:0','-c:v','libx264','-pix_fmt','yuv420p','-crf','22',
      '-movflags','+faststart','-y',output],{stdio:['pipe','ignore','inherit']});
    const done=once(encoder,'close');
    for(let i=0;i<duration*fps;i++) {
      await evaluate('window.renderFrame('+i/fps+')');
      const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:94});
      if(!encoder.stdin.write(Buffer.from(data,'base64'))) await once(encoder.stdin,'drain');
    }
    encoder.stdin.end();
    if((await done)[0]!==0) throw Error('FFmpeg failed');
  } finally {
    encoder?.kill();
    if(browser.exitCode===null && browser.signalCode===null) {
      const closed=once(browser,'close');
      browser.kill();
      await closed;
    }
    rmSync(profile,{recursive:true,force:true,maxRetries:4});
  }
}
