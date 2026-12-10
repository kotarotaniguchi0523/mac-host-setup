// Runs inside the trusted safe-output job before gh-aw initializes its handler.
const { loadAgentOutput } = require(path.join(actionsDir, 'load_agent_output.cjs'));
const { resolveTargetRepoConfig, resolveAndValidateRepo } = require(path.join(actionsDir, 'repo_helpers.cjs'));
const settings = JSON.parse(process.env.GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG);
const policy = settings.push_to_pull_request_branch;
const pushes = (loadAgentOutput().items || []).filter(item => item.type === 'push_to_pull_request_branch');
if (pushes.length > 1) throw new Error('Expected at most one repair target');
if (pushes.length === 1) {
  const item = pushes[0];
  const { defaultTargetRepo, allowedRepos } = resolveTargetRepoConfig(policy);
  const target = resolveAndValidateRepo(item, defaultTargetRepo, allowedRepos, 'repair');
  if (!target.success) throw new Error('Unexpected repair repository');
  const number = Number(item.pull_request_number);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Missing repair PR number');
  const { data: pr } = await github.rest.pulls.get({ ...target.repoParts, pull_number: number });
  const bots = ['renovate[bot]', 'dependabot[bot]', 'github-actions[bot]', process.env.REPAIR_APP_SLUG + '[bot]'];
  const trusted = pr.user.login === context.repo.owner || (pr.user.type === 'Bot' && bots.includes(pr.user.login));
  if (!trusted || pr.state !== 'open' || pr.head.repo?.full_name !== target.repo) throw new Error('Ineligible repair PR');
  const run = context.payload.workflow_run;
  if (run && (target.repo !== process.env.GITHUB_REPOSITORY || run.head_sha !== pr.head.sha ||
      run.head_branch !== pr.head.ref || (run.pull_requests?.length && !run.pull_requests.some(p => p.number === number)))) {
    throw new Error('Repair target does not match the failed run');
  }
  // The native handler rechecks this identity immediately before writing.
  policy.required_author = pr.user.login;
  policy.target = String(number);
  process.env.GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG = JSON.stringify(settings);
}
