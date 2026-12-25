import {execFileSync} from 'node:child_process';
import {accessSync,constants,copyFileSync,existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {fetchPR} from './github.mjs';
import {prompt,validate} from './lesson.mjs';
import {bundle} from './bundle.mjs';
import {chrome,render} from './render.mjs';
import {publish} from './artifacts.mjs';

process.umask(0o077);
const [repo,root,action,number,revision,issue]=process.argv.slice(2);
const pr=fetchPR(repo,number);
if(action!=='prepare' && revision!==pr.id) throw Error('PR changed. Start a new run.');
const dir=join(root,'v2',number,pr.id);
mkdirSync(dir,{recursive:true});
const html=join(dir,'lesson.html'),movie=join(dir,'lesson.mp4');
const ready=existsSync(html)&&existsSync(movie);
if(action==='prepare') {
  if(!ready) accessSync(chrome,constants.X_OK);
  console.log(JSON.stringify({revision:pr.id,brief:ready?'':prompt+'\n'+JSON.stringify(pr.read())}));
} else if(action==='render') {
  const lesson=JSON.parse(readFileSync(0,'utf8'));
  validate(lesson);
  const hash=createHash('sha256').update(readFileSync(new URL('pnpm-lock.yaml',import.meta.url))).digest('hex');
  const deps=join(root,'deps',hash);
  mkdirSync(deps,{recursive:true});
  for(const name of ['package.json','pnpm-lock.yaml'])
    copyFileSync(new URL(name,import.meta.url),join(deps,name));
  execFileSync('pnpm',['install','--frozen-lockfile','--ignore-scripts'],{cwd:deps,timeout:120000});
  writeFileSync(join(dir,'scene.js'),lesson.source);
  writeFileSync(html,bundle(join(deps,'node_modules/three'),lesson));
  await render(dir,movie+'.tmp.mp4');
  renameSync(movie+'.tmp.mp4',movie);
  console.log('Rendered');
} else if(action==='publish' && ready) {
  console.log((await publish(repo,number,pr.id,dir,issue)).join('\n'));
} else throw Error('Invalid step or incomplete render');
