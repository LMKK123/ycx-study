import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const { envId, region } = JSON.parse(readFileSync(new URL('../cloudbaserc.json', import.meta.url), 'utf8'))

// The Windows npm installation exposes the CloudBase CLI as tcb.cmd.
const validConfigToken = value => typeof value === 'string' && /^[a-z0-9-]+$/.test(value)
if (!validConfigToken(envId) || !validConfigToken(region)) {
  throw new Error('Invalid CloudBase environment or region in cloudbaserc.json')
}
const deployArgs = [
  'hosting', 'deploy', './dist-cloudbase', '--env-id', envId, '--region', region,
  '--verify', '--concurrency', '5', '--retry-count', '5', '--retry-interval', '3000',
]

function run(command, args, shell = false) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(process.execPath, ['scripts/build-cloudbase.mjs'])
if (process.platform === 'win32') {
  run('tcb.cmd ' + deployArgs.join(' '), [], true)
} else {
  run('tcb', deployArgs)
}
run(process.execPath, ['scripts/verify-cloudbase-release.mjs'])
