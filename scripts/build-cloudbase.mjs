import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const config = JSON.parse(readFileSync(new URL('../cloudbaserc.json', import.meta.url), 'utf8'))
assert.equal(config.envId, 'ycx-d0gvm56pa0e15ba9d')
assert.equal(config.region, 'ap-shanghai')
const env = {
  ...process.env,
  VITE_DATA_BACKEND: 'cloudbase',
  VITE_CLOUDBASE_ENV_ID: config.envId,
  VITE_CLOUDBASE_REGION: config.region,
  VITE_WEB_ASSET_BASE_URL: '',
  VITE_WEB_PUBLIC_BASE_URL: '',
}
const settings = { ...loadEnv('production', root, 'VITE_'), ...env }
assert(settings.VITE_CLOUDBASE_PUBLISHABLE_KEY && !settings.VITE_CLOUDBASE_PUBLISHABLE_KEY.startsWith('replace-'), 'Configure the CloudBase publishable key in .env.local')
for (const args of [
  ['scripts/build-reader.mjs'],
  ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'dist-cloudbase'],
  ['scripts/test-cloudbase-only.mjs'],
]) {
  const result = spawnSync(process.execPath, args, {
    cwd: root, env: { ...env, STUDY_BUILD_DIRECTORY: 'dist-cloudbase' }, stdio: 'inherit',
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}
console.log('CloudBase build ready: dist-cloudbase (ap-shanghai).')
