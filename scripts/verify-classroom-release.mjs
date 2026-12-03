import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const origin = process.argv[2] || process.env.STUDY_RELEASE_URL || 'https://ycx.lununl.cn'
const paths = []
async function walk(dir = '') {
  for (const entry of await readdir(join('dist', dir), { withFileTypes: true })) {
    const path = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) await walk(path)
    else paths.push(path)
  }
}
await walk()
const hash = data => createHash('sha256').update(data).digest('hex')
for (let index = 0; index < paths.length; index += 4) {
  await Promise.all(paths.slice(index, index + 4).map(async path => {
    const local = await readFile(join('dist', path))
    const response = await fetch(`${origin}/${path}?classroom-release=1`, { signal: AbortSignal.timeout(20000) })
    assert(response.ok, `${response.status} ${path}`)
    assert.equal(hash(Buffer.from(await response.arrayBuffer())), hash(local), `Deployed content differs: ${path}`)
  }))
}
const home = await readFile(join('dist', paths.find(path => /DailyHome-.*\.js$/.test(path))), 'utf8')
const classroom = await readFile(join('dist', paths.find(path => /ClassroomExercises-.*\.js$/.test(path))), 'utf8')
assert(home.includes('上课练习题') && home.includes('导入 / 管理习题'))
assert(classroom.includes('classroom') && classroom.includes('导入上课习题'))
console.log(`PASS deployed release: all ${paths.length} production files match the verified build; classroom entry and import module are live at ${origin}.`)
