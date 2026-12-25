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

// Manual entry point and common child for both triggers. Do not automatically
// retry a paid generation. Resume a paused run after checking its local output.
const generate = T3.workflow('pr-review-lab', {
  version: 1, payload: Schema.Struct({number: Schema.Number}),
  concurrency: 1, resumeAfter: [],
}, Effect.fn(function* ({number}) {
  if (!validNumber(number)) return yield* T3.skip('Invalid PR number');
  yield* T3.title(`PR #${number} · Review Lab`);
  yield* T3.step('generate', {returns: Schema.Boolean}, Effect.tryPromise({
    try: async signal => {
      await run(command, [String(number)], {signal, timeout: 30 * 60 * 1000});
      return true;
    },
    catch: () => Error(`Generation failed for PR #${number}. Check eligibility, authentication and local output.`),
  }));
}));

const dispatch = Effect.fn(function* (number) {
  yield* T3.title(`PR #${number} · Review Lab`);
  const result = yield* T3.invoke('lesson', generate, {number});
  if (result.outcome !== 'completed') return yield* T3.stop(result.outcome);
});

T3.workflow('pr-review-lab-opened', {
  version: 1, payload: T3.PullRequest,
  triggers: [T3.pullRequests.opened({project})],
}, Effect.fn(function* (pr) {
  if (pr.host !== 'github.com' || pr.repository !== repository || !validNumber(pr.number))
    return yield* T3.skip('Unrelated PR');
  yield* dispatch(pr.number);
}));

T3.workflow('pr-review-lab-hook', {
  version: 1, payload: T3.WebhookRequest, triggers: [T3.webhook('github')],
  resumeAfter: [],
}, Effect.fn(function* (request) {
  const number = yield* T3.step('verify', {returns: Schema.NullOr(Schema.Number)}, Effect.tryPromise({
    try: () => verifiedNumber(request),
    catch: () => Error('Check the Review Lab webhook secret in Keychain'),
  }));
  if (number === null) return yield* T3.skip('Invalid signature or unrelated event');
  yield* dispatch(number);
}));
