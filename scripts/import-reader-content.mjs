import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { validateReaderContent } from '../reader/src/content.js'

const input = process.argv.find((arg, i) => i > 1 && !arg.startsWith('--'))
if (!input) throw new Error('用法：node scripts/import-reader-content.mjs <JSON 文件或目录> [--check]')
const path = resolve(input), root = resolve('public/raz-reader')
const files = statSync(path).isDirectory() ? readdirSync(path).filter(name => name.endsWith('.json')).map(name => join(path, name)) : [path]
if (!files.length) throw new Error('未找到 JSON 文件')
const library = JSON.parse(readFileSync(join(root, 'library/index.json'), 'utf8'))
const contentDirectory = join(root, 'content'), indexPath = join(contentDirectory, 'index.json')
const index = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : { version: 1, books: [] }
const pending = new Map()
let incomplete = 0
for (const file of files) {
  const content = JSON.parse(readFileSync(file, 'utf8'))
  const summary = library.books.find(book => book.id === content.bookId)
  if (!summary) throw new Error(`${file}：未知 bookId`)
  const book = JSON.parse(readFileSync(join(root, summary.detail), 'utf8'))
  const errors = validateReaderContent(content, book)
  if (errors.length) throw new Error(`${file}\n${errors.join('\n')}`)
  const destination = join(contentDirectory, `${book.id}.json`)
  const merged = pending.get(destination) || (existsSync(destination) ? JSON.parse(readFileSync(destination, 'utf8')) : { version: 1, bookId: book.id, pages: [] })
  for (const page of content.pages) {
    let target = merged.pages.find(row => row.pageId === page.pageId)
    if (!target) { target = { pageId: page.pageId, segments: [] }; merged.pages.push(target) }
    for (const segment of page.segments) {
      if (!segment.english.trim() || !segment.chinese.trim()) incomplete++
      const existing = target.segments.find(row => row.hotspotId === segment.hotspotId)
      const clean = { hotspotId: segment.hotspotId, english: segment.english, chinese: segment.chinese, chunks: segment.chunks || [], ...(segment.rect ? { rect: segment.rect } : {}) }
      // Import blank templates safely without erasing previously filled text.
      if (existing) {
        if (!clean.english.trim()) clean.english = existing.english
        if (!clean.chinese.trim()) clean.chinese = existing.chinese
        if (!clean.chunks.length && clean.english === existing.english && clean.chinese === existing.chinese) clean.chunks = existing.chunks || []
        Object.assign(existing, clean)
      } else target.segments.push(clean)
    }
  }
  const mergedErrors = validateReaderContent(merged, book)
  if (mergedErrors.length) throw new Error(`${file} 与已导入文本合并后校验失败：${mergedErrors.join('；')}`)
  pending.set(destination, merged)
  if (!index.books.includes(book.id)) index.books.push(book.id)
}
// Validate every file before writing anything.
if (!process.argv.includes('--check')) {
  mkdirSync(contentDirectory, { recursive: true })
  for (const [destination, content] of pending) writeFileSync(destination, JSON.stringify(content, null, 2) + '\n')
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n')
}
console.log(`${process.argv.includes('--check') ? '校验通过' : '已导入'} ${pending.size} 本绘本；${incomplete} 个片段的双语文本尚未齐全。导入后运行 npm run build:cloudbase。`)
