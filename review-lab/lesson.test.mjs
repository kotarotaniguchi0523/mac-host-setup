import assert from 'node:assert/strict';
import test from 'node:test';
import {validate} from './lesson.mjs';
import {fetchPR} from './github.mjs';
import {bundle} from './bundle.mjs';
import {mkdtempSync, cpSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const scene = {
  title:'title',explanation:'why',file:'a.js:1',nodes:['A','B'],focus:1,
  condition:'if?',counterexample:'stop',stop:0
};
const question = {question:'why?', choices:['x','y'],answer:0,explanation:'because'};
const lesson = {title:'</script><img src=x>',scenes:Array(3).fill(scene),quiz:Array(2).fill(question)};

test('bounded lesson with valid indices and only declared data', () => {
  validate(lesson);
  for(const change of [{stop:2},{focus:-1},{nodes:['one']},{code:'x'},{file:''}]) {
    assert.throws(()=>validate({...lesson,scenes:[scene,scene,{...scene,...change}]}));
  }
  assert.throws(()=>validate({...lesson,quiz:[question,{...question,answer:2}]}));
  assert.throws(()=>validate({...lesson,title:'a'.repeat(41)}));
});

test('standalone HTML embeds the model response as data', t => {
  const dir=mkdtempSync(join(tmpdir(),'lab-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  cpSync(new URL('./player',import.meta.url),dir,{recursive:true});
  for (const name of ['three.module.js','three.core.js','LICENSE']) writeFileSync(join(dir,name),'stub');
  const result=bundle(dir,lesson);
  assert.ok(!result.includes(lesson.title));
  assert.ok(result.includes(Buffer.from(JSON.stringify(lesson)).toString('base64')));
  assert.ok(!result.includes('src="player.js"'));
});

test('reject invalid PR arguments before running gh', () => {
  for(const input of ['0','-1','2;echo','../42','1234567890']) {
    assert.throws(()=>fetchPR('sample/project',input),/Invalid PR/);
  }
});
