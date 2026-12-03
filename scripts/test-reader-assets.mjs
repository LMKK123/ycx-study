import assert from 'node:assert/strict'
import { resolveAssetUrl, validateAssetBase } from '../reader/src/assetUrl.js'

const base = 'https://storage.example.com/media/raz-reader/v1/'
assert.equal(validateAssetBase(base.slice(0, -1)), base)
assert.equal(validateAssetBase(''), '')
assert.equal(resolveAssetUrl('library/books/a/pages/001.webp', base), `${base}library/books/a/pages/001.webp`)
assert.equal(resolveAssetUrl('library/audio/中文 名称.mp3', base), `${base}library/audio/%E4%B8%AD%E6%96%87%20%E5%90%8D%E7%A7%B0.mp3`)
assert.equal(resolveAssetUrl('library/index.json', 'http://localhost:5173/raz-reader/'), 'http://localhost:5173/raz-reader/library/index.json')
for (const path of ['', '/library/index.json', '../secret', 'library/../secret', 'https://evil.com/a', '//evil.com/a', 'library/%2e%2e/secret', 'library/a\\b', 'library/a?b', 'library/a#b', 'library//index.json']) {
  assert.throws(() => resolveAssetUrl(path, base), /路径无效/)
}
for (const value of ['http://storage.example.com/', 'https://user:secret@storage.example.com/', `${base}?token=secret`, `${base}#fragment`]) {
  assert.throws(() => validateAssetBase(value))
}
console.log('PASS: COS and local URL resolution, Unicode filenames, invalid bases, and path traversal rejection.')
