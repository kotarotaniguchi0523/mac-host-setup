import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

function gh(...args) {
  return execFileSync('gh',args,{encoding:'utf8',cwd:tmpdir(),timeout:60000, maxBuffer:32*1024*1024}).trim();
}

function api(path,method='GET',data) {
  const args=['api','--hostname','github.com',path,'--method',method];
  if(data) args.push('--input','-');
  return JSON.parse(execFileSync('gh',args,{input:JSON.stringify(data),encoding:'utf8',
    timeout:90000,cwd:tmpdir(),maxBuffer:32*1024*1024}));
}

// Same reservation and binary upload protocol as github/gh-pr-artifact.
async function upload(repoId,number,bytes) {
  const name='review-lab.mp4', content_type='video/mp4';
  const grant=api('repositories/'+repoId+'/pulls/'+number+'/artifacts/attachment-uploads',
    'POST',{name,content_type,size:bytes.length});
  if(!grant.upload_token) throw Error('Missing attachment grant');
  const url=new URL('https://uploads.github.com/user-attachments/assets');
  url.search=new URLSearchParams({repository_id:String(repoId),name,content_type,upload_token:grant.upload_token});
  const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),
    headers:{Authorization:'Bearer '+gh('auth','token','--hostname','github.com'),
      Accept:'application/vnd.github+json','Content-Type':'application/octet-stream'},body:bytes});
  if(!response.ok) throw Error('Video upload failed: '+response.status);
  return (await response.json()).url;
}

export function targets(repo,linked,issue) {
  const issues=issue ? [Number(issue)] : linked.filter(item=>
    item.repository?.nameWithOwner===repo).map(item=>item.number);
  if(issues.some(n=>!Number.isSafeInteger(n)||n<=0||n>999999999)) throw Error('Invalid issue');
  return [...new Set(issues)].map(n=>'repos/'+repo+'/issues/'+n);
}

export async function publish(repo,number,revision,dir,issue) {
  const base='repos/'+repo, pr=base+'/pulls/'+number;
  const current=api(pr);
  const head=current.head.sha;
  if(current.base.sha+'-'+head!==revision || current.base.repo.private!==false ||
     current.head.repo?.full_name!==repo) throw Error('PR changed before publication');
  const linked=issue?[]:api('graphql','POST',{
    query:'query($owner:String!,$repo:String!,$n:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$n){closingIssuesReferences(first:50){nodes{number repository{nameWithOwner}}}}}}',
    variables:{owner:repo.split('/')[0],repo:repo.split('/')[1],n:Number(number)}
  }).data.repository.pullRequest.closingIssuesReferences.nodes;
  const issues=targets(repo,linked,issue);
  for(const path of issues) if(api(path).pull_request) throw Error('Expected issue, got PR');
  const html=readFileSync(join(dir,'lesson.html'),'utf8');
  const attachment=join(dir,'video-url');
  const video=existsSync(attachment)?readFileSync(attachment,'utf8'):
    await upload(current.base.repo.id,number,readFileSync(join(dir,'lesson.mp4')));
  if(!/^https:\/\/github\.com\/user-attachments\/assets\/[\da-f-]+$/i.test(video))
    throw Error('Unexpected attachment URL');
  writeFileSync(attachment,video);
  const docs=[
    ['review-lab-video','generic','PR #'+number+' · '+head+'\n\n'+video+'\n'],
    ['review-lab-interactive','embedded_html',html],
  ];
  const links=[];
  const existing=api(pr+'/artifacts?per_page=100');
  for(const [name,type,body] of docs) {
    const old=existing.find(item=>item.name===name);
    const result=old?.commit_oid===head && old.body===body ? old :
      api(pr+'/artifacts/'+name,'PUT',{type,body,commit_oid:head});
    links.push(result.html_url ?? current.html_url+'/artifacts/'+result.number);
  }
  for(const path of issues) {
    const list=api(path+'/artifacts?per_page=100');
    const login=gh('api','--hostname','github.com','user','--jq','.login');
    for(const [key,type,body] of docs) {
      const name=key+'-pr-'+number;
      const old=list.find(item=>item.name===name && item.creator.login===login);
      const result=old?.body===body ? old : old ? api(path+'/artifacts/'+old.number,'PATCH',{body}) :
        api(path+'/artifacts','POST',{name,type,body});
      links.push(result.html_url);
    }
  }
  return links;
}
