import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Only trusted player code enters script elements. Encode all model output as data.
export function bundle(dir, lesson) {
  const read=name=>readFileSync(join(dir,name),'utf8');
  const moduleURL=js=>'data:text/javascript;base64,'+Buffer.from(js).toString('base64');
  const imports={
    'three-core': moduleURL(read('three.core.js')),
    'three': moduleURL(read('three.module.js').replaceAll("'./three.core.js'","'three-core'"))
  };
  const data=Buffer.from(JSON.stringify(lesson)).toString('base64');
  const player=read('player.js').replace('"./three.module.js"','"three"');
  return read('index.html').replace('<head>',()=>'<head><!--'+read('LICENSE')+'-->')
    .replace("script-src 'self'; style-src 'self'; connect-src 'self'", "script-src 'unsafe-inline' data:; style-src 'unsafe-inline'")
    .replace('<link rel="stylesheet" href="player.css">',()=>'<style>'+read('player.css')+'</style>')
    .replace('<script type="module" src="player.js"></script>',()=>
      '<script type="importmap">'+JSON.stringify({imports})+'</script>\n'+
      '<script type="module">const lesson=JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64("'+data+'")));\n'+
      player+'</script>');
}
