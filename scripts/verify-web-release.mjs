import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { startupEntryOf as entryOf } from './inline-startup.mjs'

const origin = process.argv[2] || process.env.STUDY_RELEASE_URL || 'https://ycx.lununl.cn'
const localEntry = entryOf(await readFile('dist/index.html', 'utf8'))
assert(localEntry, 'Build first: dist/index.html has no entry script')
const read = async path => {
  const url = new URL(path, origin)
  url.searchParams.set('release-check', Date.now())
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), cache: 'no-store' })
  assert(response.ok, `${response.status}: ${url.pathname}`)
  return Buffer.from(await response.arrayBuffer())
}
const actualEntry = entryOf((await read('/')).toString('utf8'))
assert.equal(actualEntry, localEntry, `正式入口仍是其他版本：${actualEntry}；本次构建：${localEntry}。请确认发布目标为 Worker study-helper-vocabulary-cn。`)
const assets = await readdir('dist/assets')
const paths = [localEntry, ...assets.filter(name => /^(Admin|dailyLearning)-.*\.js$/.test(name)).map(name => `/assets/${name}`)]
assert(paths.length >= 3, 'The build must contain admin and daily learning modules')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
await Promise.all(paths.map(async path => {
  const [local, remote] = await Promise.all([readFile(join('dist', path.replace(/^\//, ''))), read(path)])
  assert.equal(hash(remote), hash(local), `线上内容与本次构建不一致：${path}`)
}))
console.log(`PASS: ${origin} 的入口、后台和每日计划模块均与本次构建一致。`)
