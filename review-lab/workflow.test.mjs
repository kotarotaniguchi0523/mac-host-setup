import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Exercise the actual template with a local stand-in for the T3 globals.
// No server, Keychain, GitHub or model call is needed.
test('Review Lab routes only authenticated PR numbers to the fixed executable', async () => {
  const key = randomBytes(32).toString('hex');
  const repository = 'sample/project';
  const template = readFileSync(new URL('./workflow.ts', import.meta.url), 'utf8')
    .replace('@repository@', JSON.stringify(repository)).replace('@project@', '"/project"')
    .replace('@command@', '"/bin/lesson"')
    .replace('const run = promisify(execFile);', 'const run = T3.exec;');
  const workflows = new Map();
  const calls = [];
  const T3 = {
    exec: async (file, args) => {
      if (file === '/usr/bin/security') return {stdout: key + '\n'};
      assert.equal(file,'/bin/lesson');
      calls.push(args);
      return {stdout: args[0]==='prepare' ? JSON.stringify({revision:'rev',brief:'compose'}) : 'ok'};
    },
    workflow(name, config, body) { workflows.set(name, body); return body; },
    webhook: name => name,
    pullRequests: {opened: options => options},
    *step(name, options, effect) { return yield effect.try(); },
    *invoke(name, body, input) { yield* body(input); return {outcome:'completed'}; },
    *title() {},
    *subject() {},
    *agent(name, options) {
      assert.equal(options.model.instanceId,'claudeAgent');
      assert.equal(options.model.model,'claude-opus-5-6');
      return {value:{source:'test'}};
    },
    *skip() {},
  };
  const schema = {optional:x=>x,Array:x=>x,Struct: fields => fields, NullOr: type => type};
  const module = await import('data:text/javascript;base64,' + Buffer.from(
    template.replace('const repository =', 'export function register(T3, Schema, Effect) {\nconst repository =') + '\n}'
  ).toString('base64'));
  module.register(T3, schema, {fn: f => f, tryPromise: options => options});
  const call = async (name, input) => {
    const iterator = workflows.get('pr-review-lab' + name)(input);
    let result = iterator.next();
    while (!result.done) result = iterator.next(await result.value);
  };
  const repo = {full_name: repository, private: false};
  const pr = {number: 42, base:{repo}, head:{repo}};
  const event = {action:'synchronize', number:42, pull_request:pr, repository:repo};
  const sign = data => {
    const body = JSON.stringify(data);
    const digest = createHmac('sha256',key).update(body).digest('hex');
    return {method:'POST',body,headers:{'x-github-event':'pull_request','x-hub-signature-256':'sha256=' + digest}};
  };
  await call('-hook', {...sign(event), body: JSON.stringify(event) + ' '});
  await call('-hook', sign({...event, action:'closed'}));
  await call('-hook', sign({...event, pull_request:{...pr,head:{repo:{full_name:'foreign/project'}}}}));
  await call('-hook', sign({...event, repository:{...repo, private:true}}));
  await call('-opened', {host:'github.com',repository:'foreign/project',number:42});
  await call('', {number:'42;echo'});
  await call('-request',{method:'POST',body:'{"number":42,"prompt":"ignored"}'});
  await call('-request',{method:'GET',body:'{"number":42}'});
  assert.deepEqual(calls, []);
  await call('-hook', sign(event));
  await call('-opened', {host:'github.com',repository,number:43});
  await call('', {number:44});
  await call('-request',{method:'POST',body:'{"number":45}'});
  assert.deepEqual(calls, ['42','43','44','45'].flatMap(n=>[
    ['prepare',n],['render',n,'rev'],['publish',n,'rev']
  ]));
});
