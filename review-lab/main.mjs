import { accessSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchPR } from './github.mjs';
import { direct, validate } from './lesson.mjs';
import { bundle } from './bundle.mjs';
import { chrome, render } from './render.mjs';

process.umask(0o077);
const [repo, root, assets, number, ...extra] = process.argv.slice(2);
if (!number || extra.length) throw Error('Usage: pr-review-lab <PR number>');
const pr = fetchPR(repo, number);
const dir = join(root,number,pr.id);
mkdirSync(dir,{recursive:true});
const lock=join(dir,'.busy');
mkdirSync(lock);
try {
  const json=join(dir,'lesson.json');
  const html=join(dir,'lesson.html');
  const movie=join(dir,'lesson.mp4');
  if (!existsSync(movie)) accessSync(chrome,constants.X_OK);
  if (!existsSync(json)) {
    const lesson=direct(pr.read());
    writeFileSync(json+'.tmp',JSON.stringify(lesson,null,2));
    renameSync(json+'.tmp',json);
  }
  const lesson=JSON.parse(readFileSync(json,'utf8'));
  validate(lesson);
  if (!existsSync(html) || !existsSync(movie)) {
    writeFileSync(html+'.tmp',bundle(assets,lesson));
    renameSync(html+'.tmp',html);
    await render(dir,movie+'.tmp.mp4');
    renameSync(movie+'.tmp.mp4',movie);
  }
  console.log(html+'\n'+movie);
} finally {
  rmSync(lock,{recursive:true});
}
