import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve('public/raz-reader')
const output = resolve(process.argv[2] || 'reader-content/templates')
mkdirSync(output, { recursive: true })
const index = JSON.parse(readFileSync(resolve(root, 'library/index.json'), 'utf8'))
let written = 0, missing = 0
for (const summary of index.books) {
  const book = JSON.parse(readFileSync(resolve(root, summary.detail), 'utf8'))
  const contentPath = resolve(root, `content/${book.id}.json`)
  const content = existsSync(contentPath) ? JSON.parse(readFileSync(contentPath, 'utf8')) : null
  const target = resolve(output, `${book.id}.json`)
  const value = {
    version: 1, bookId: book.id, title: book.title,
    pages: book.pages.filter(page => page.hotspots.length).map(page => ({
      pageId: page.id, imagePath: `public/raz-reader/${page.image}`, width: page.width, height: page.height,
      segments: page.hotspots.map(h => {
        const previous = content?.pages.find(p => p.pageId === page.id)?.segments.find(s => s.hotspotId === h.id)
        if (!previous?.english && !h.text) missing++
        return { hotspotId: h.id, english: previous?.english || h.text || '', chinese: previous?.chinese || '', rect: previous?.rect || null, originalRect: h.rect, chunks: previous?.chunks || [] }
      })
    }))
  }
  // Never overwrite edits made by a human or another AI.
  if (!existsSync(target)) { writeFileSync(target, JSON.stringify(value, null, 2) + '\n'); written++ }
}
console.log(`导出 ${written} 本模板到 ${output}；已存在的文件保留。原始书库待补英文 ${missing} 个片段；模板不会自动上线。`)
