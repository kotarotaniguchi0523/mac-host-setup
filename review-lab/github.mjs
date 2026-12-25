import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

export function fetchPR(repo, number) {
  if(!/^[1-9]\d{0,8}$/.test(number) || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('Invalid PR');
  const api = path => JSON.parse(execFileSync('gh',['api','--hostname','github.com',
    'repos/'+repo+'/pulls/'+number+path],{encoding:'utf8',cwd:tmpdir(),maxBuffer:16*1024*1024}));
  const pr=api('');
  if(pr.base.repo.private !== false || pr.base.repo.full_name!==repo || pr.head.repo?.full_name!==repo ||
     !['OWNER','MEMBER','COLLABORATOR'].includes(pr.author_association) &&
     !['renovate[bot]','dependabot[bot]','hoshuhoo[bot]','github-actions[bot]'].includes(pr.user.login))
    throw Error('Only trusted same-repository public PRs are eligible');
  const revision = p=>p.base.sha+'-'+p.head.sha;
  const id=revision(pr);
  if(!/^[0-9a-f]{40}-[0-9a-f]{40}$/.test(id)) throw Error('Invalid revision');
  return {id, read() {
    const files=api('/files?per_page=100');
    if(revision(api(''))!==id) throw Error('PR changed during fetch. Retry.');
    let budget=48000;
    const patches=files.map(({filename,patch='',additions,deletions})=>{
      const excerpt=(patch ?? '').slice(0,Math.min(8000,budget));
      budget-=excerpt.length;
      return {filename,additions,deletions,excerpt,partial:!patch || excerpt.length<patch.length};
    });
    return {number,changedFiles:pr.changed_files,patches};
  }};
}
