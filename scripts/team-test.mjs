import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source = readFileSync('.github/workflows/team.yml','utf8')
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor
const [route,draft] = source.split(/script: \|\r?\n/).slice(1).map(block =>
  new AsyncFunction('context','github','core','process',block.split(/\r?\n  draft:/)[0]))
for (const role of ['neon','codex','muse','pickle']) {
  const issue = {title:'[Task] sample',body:'### 담당 역할\n\n'+role+'\n\n### 목표',user:{login:'owner'},state:'open',labels:[]}
  const run = {head_branch:role+'/42-sample',head_sha:'abc'}
  const context = {repo:{owner:'owner'},issue:{number:42},payload:{workflow_run:run}}
  const prs = []
  const github = {rest:{
    issues:{
      get:()=>({data:issue}),
      addLabels:({labels})=>issue.labels.push({name:labels[0]}),
      addAssignees:({assignees})=>{assert.deepEqual(assignees,[role]);return {data:{assignees:[{login:role}]}}}
    },
    repos:{getBranch:()=>({data:{commit:{sha:'abc'}}})},
    pulls:{list:()=>({data:prs}),create:pr=>prs.push(pr)}
  }}
  const args = [context,github,{setFailed:assert.fail},{env:{TEAM:JSON.stringify({[role]:role})}}]
  await draft(...args)
  assert.equal(prs.length,0)
  await route(...args)
  assert.equal(issue.labels[0].name,'role:'+role)
  await draft(...args)
  await draft(...args)
  assert.equal(prs.length,1)
  assert.equal(prs[0].draft,true)
  assert.equal(prs[0].base,'main')
}
console.log('Four roles and duplicate PR checks passed')
