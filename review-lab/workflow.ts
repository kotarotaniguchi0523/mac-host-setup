// Home Manager substitutes the repository name and JSON-encoded absolute paths.
import { execFile } from 'node:child_process';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const repository = @repository@;
const project = @project@;
const command = @command@;
const run = promisify(execFile);
const validNumber = n => Number.isSafeInteger(n) && n > 0 && n <= 999999999;

// The webhook path is a bearer secret. Also authenticate the original body
// inside a step. Only a PR number or null goes into the step's result.
async function verifiedNumber({method, headers, body}) {
  const signature = headers['x-hub-signature-256'];
  if (method !== 'POST' || headers['x-github-event'] !== 'pull_request' ||
      !/^sha256=[a-f0-9]{64}$/.test(signature)) return null;

  const {stdout} = await run('/usr/bin/security', [
    'find-generic-password', '-s', 'pr-review-lab.github-webhook', '-w',
  ], {timeout: 15000});
  const key = stdout.replace(/\r?\n$/, '');
  if (!key) throw Error('Empty webhook secret');
  const expected = createHmac('sha256', key).update(body, 'utf8').digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) return null;

  let event;
  try { event = JSON.parse(body); } catch { return null; }
  const pr = event?.pull_request;
  if (!['opened', 'reopened', 'synchronize', 'ready_for_review'].includes(event?.action) ||
      event.repository?.full_name !== repository || event.repository.private !== false ||
      !validNumber(event.number) || pr?.number !== event.number ||
      pr.base?.repo?.full_name !== repository || pr.head?.repo?.full_name !== repository) return null;
  return event.number;
}

// All effects below have independent journal entries. A publication retry
// resumes from the saved agent result and rendered files.
const lessonSchema = Schema.Struct({
  title: Schema.String, seconds: Schema.Number,
  controls: Schema.Array(Schema.String), source: Schema.String,
});
const generate = T3.workflow('pr-review-lab', {
  version: 2, payload: Schema.Struct({number: Schema.Number, issue: Schema.optional(Schema.Number)}),
  concurrency: 1, resumeAfter: [],
}, Effect.fn(function* ({number, issue}) {
  if (!validNumber(number) || (issue !== undefined && !validNumber(issue)))
    return yield* T3.skip('Invalid PR or issue');
  yield* T3.subject(`https://github.com/${repository}/pull/${number}`);
  yield* T3.title(`PR #${number} · Review Lab`);
  const task = (name, args, input) => T3.step(name, {returns: Schema.String}, Effect.tryPromise({
    try: async signal => {
      const child = run(command, [name, String(number), ...args], {
        signal, timeout: 30 * 60 * 1000, maxBuffer: 2 * 1024 * 1024,
      });
      child.child?.stdin.end(input);
      return (await child).stdout.trim();
    },
    catch: () => Error(`Review Lab ${name} failed for PR #${number}. Inspect the failed step and local cache.`),
  }));
  const {revision, brief} = JSON.parse(yield* task('prepare', []));
  if (brief) {
    const result = yield* T3.agent('author', {
      project, model: {instanceId:'claudeAgent', model:'claude-opus-5-6'},
      runtimeMode:'approval-required', timeout:'20 minutes', returns: lessonSchema,
      title:`Three.js · PR #${number}`, brief,
    });
    yield* task('render', [revision], JSON.stringify(result.value));
  }
  const targets = issue === undefined ? [] : [String(issue)];
  const links = yield* task('publish', [revision, ...targets]);
  yield* T3.title(`PR #${number} · Review Lab · 公開済み`);
  return links;
}));

const dispatch = Effect.fn(function* (number) {
  yield* T3.title(`PR #${number} · Review Lab`);
  const result = yield* T3.invoke('lesson', generate, {number});
  if (result.outcome !== 'completed') return yield* T3.stop(result.outcome);
});

T3.workflow('pr-review-lab-opened', {
  version: 2, payload: T3.PullRequest,
  triggers: [T3.pullRequests.opened({project})],
}, Effect.fn(function* (pr) {
  if (pr.host !== 'github.com' || pr.repository !== repository || !validNumber(pr.number))
    return yield* T3.skip('Unrelated PR');
  yield* dispatch(pr.number);
}));

T3.workflow('pr-review-lab-hook', {
  version: 2, payload: T3.WebhookRequest, triggers: [T3.webhook('github')],
  resumeAfter: [],
}, Effect.fn(function* (request) {
  const number = yield* T3.step('verify', {returns: Schema.NullOr(Schema.Number)}, Effect.tryPromise({
    try: () => verifiedNumber(request),
    catch: () => Error('Check the Review Lab webhook secret in Keychain'),
  }));
  if (number === null) return yield* T3.skip('Invalid signature or unrelated event');
  yield* dispatch(number);
}));

// T3's private hook URL authenticates these POSTs. Never accept a repository,
// shell command, Issue destination or agent prompt from the caller.
T3.workflow('pr-review-lab-request', {
  version: 1, payload: T3.WebhookRequest, triggers: [T3.webhook('review')],
  resumeAfter: [],
}, Effect.fn(function* ({method,body}) {
  if (method !== 'POST') return yield* T3.skip('Expected POST');
  let payload;
  try { payload=JSON.parse(body); } catch { return yield* T3.skip('Invalid JSON'); }
  if (!validNumber(payload?.number) || Object.keys(payload).length!==1)
    return yield* T3.skip('Expected a PR number');
  yield* dispatch(payload.number);
}));
