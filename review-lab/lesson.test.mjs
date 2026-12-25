import assert from 'node:assert/strict';
import test from 'node:test';
import {validate} from './lesson.mjs';
import {fetchPR} from './github.mjs';
import {targets} from './artifacts.mjs';
import {bundle} from './bundle.mjs';
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const lesson={title:'</script><img src=x>',seconds:55,controls:['movie','change'],
  source:'function draw(t, mode){return new THREE.Scene()} // </script><script>bad()'};

test('require bounded Three.js source, modes and duration',()=>{
  validate(lesson);
  for(const change of [{seconds:91},{seconds:0},{source:'text'},{controls:['one']},{extra:1}])
    assert.throws(()=>validate({...lesson,...change}));
});

test('generated code is data outside the worker', t=>{
  const dir=mkdtempSync(join(tmpdir(),'lab-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,'build'));
  for (const name of ['build/three.module.js','build/three.core.js','LICENSE']) writeFileSync(join(dir,name),'stub');
  const result=bundle(dir,lesson);
  assert.ok(!result.includes(lesson.title) && !result.includes(lesson.source));
  assert.match(result,/new Worker/);
  assert.match(result,/default-src 'none'/);
});

test('limit Issue copies to same-repo closing references or explicit issue',()=>{
  const ref={number:7,repository:{nameWithOwner:'sample/project'}};
  const links=[ref,ref,{number:10,repository:{nameWithOwner:'other/project'}}];
  assert.deepEqual(targets('sample/project',links),['repos/sample/project/issues/7']);
  assert.deepEqual(targets('sample/project',links,'5'),['repos/sample/project/issues/5']);
  assert.throws(()=>targets('sample/project',links,'../3'));
});

test('reject invalid PR arguments before running gh',()=>{
  for(const input of ['0','-1','2;echo','../42','1234567890'])
    assert.throws(()=>fetchPR('sample/project',input),/Invalid PR/);
});
