import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { transform } from 'esbuild'

const source = await readFile(new URL('../src/lib/cloudbase.js', import.meta.url), 'utf8')
async function load(env) {
  const calls = []
  const { code } = await transform(source, { format: 'cjs', define: { 'import.meta.env': JSON.stringify(env) } })
  const module = { exports: {} }
  runInNewContext(code, { module, exports: module.exports, require: name => {
    if (name === './cloudbaseClient.js') return { createCloudbaseClient: config => { calls.push(config); return { from: name => name } } }
    throw new Error(`Unexpected dependency: ${name}`)
  } })
  return { client: module.exports.database, calls }
}
await assert.rejects(() => load({}), /CloudBase 环境/)
await assert.rejects(() => load({ VITE_DATA_BACKEND: 'supabase' }), /仅支持 CloudBase/)
const env = { VITE_CLOUDBASE_ENV_ID: 'test-env', VITE_CLOUDBASE_PUBLISHABLE_KEY: 'test-key' }
for (const config of [env, { ...env, VITE_DATA_BACKEND: 'cloudbase' }]) {
  const { client, calls } = await load(config)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].env, 'test-env')
  assert.equal(calls[0].publishableKey, 'test-key')
  assert.equal(client.from('tasks'), 'tasks')
}
for (const path of ['../package.json', '../../package.json']) {
  const manifest = JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
  assert(!Object.keys(manifest.dependencies || {}).some(name => name.startsWith('@supabase/')))
}
const directory = process.env.STUDY_BUILD_DIRECTORY || 'dist'
for (const name of await readdir(`${directory}/assets`)) {
  if (!name.endsWith('.js')) continue
  const text = await readFile(`${directory}/assets/${name}`, 'utf8')
  assert(!/https:\/\/[a-z0-9-]+\.supabase\.(co|in)/i.test(text), `${name}: Supabase endpoint in release`)
  assert(!/sb_publishable_/.test(text), `${name}: legacy publishable key in release`)
}
console.log('PASS: missing/legacy configuration cannot fall back, CloudBase is the only client, SDK dependencies and release endpoints contain no Supabase.')
