import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import assert from 'node:assert/strict'

const files = execFileSync('git', ['ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(Boolean)
for (const path of ['index.html','app.js','styles.css','config.js','preview/index.html','preview/login.html','preview/room.html']) {
  assert(files.includes(path), 'Missing: ' + path)
}
for (const path of files) {
  assert(!/(^|\/)\.env($|\.(?!example$))|\.(pem|key|p12)$/i.test(path), 'Private file: ' + path)
  if (!/\.(html|m?js|css|json|md|ya?ml|txt)$/i.test(path)) continue
  const source = readFileSync(path, 'utf8')
  assert(!/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|github_pat_[\w]{30,}|gh[pousr]_[\w]{30,}|sk-(?:proj-)?[\w-]{32,}/.test(source), 'Possible secret in ' + path)
  if (/\.m?js$/.test(path)) execFileSync(process.execPath, ['--check', './'+path], {stdio:'inherit'})
  if (path === 'config.js') {
    for (const key of ['GOOGLE_CLIENT_ID','RELAY_BASE_URL','AGENTS']) assert(source.includes(key + ':'), 'Missing '+key)
    assert(!/\b\w*(?:SECRET|API_KEY|PASSWORD|TOKEN)\s*:/i.test(source), 'Private config field')
  }
  if (!path.endsWith('.html')) continue
  const ids = [...source.matchAll(/\sid=["']([^"']+)["']/gi)].map(m => m[1])
  assert.equal(new Set(ids).size, ids.length, 'Duplicate id in '+path)
  for (const [,url] of source.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)) {
    if (/^(?:\w+:|\/\/|#)/.test(url)) continue
    const target = posix.join(posix.dirname(path),url.split(/[?#]/)[0])
    assert(files.includes(target), path+' missing asset '+target)
  }
}
console.log('Office checks passed')
