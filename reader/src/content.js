// Shared by the reader and the offline AI-content importer. No runtime AI calls.
const normalized = text => text.replace(/\s+/g, '').trim()
const object = value => value && typeof value === 'object' && !Array.isArray(value)
export function validateReaderContent(value, book) {
  const errors = []
  if (!object(value) || value.version !== 1 || value.bookId !== book.id || !Array.isArray(value.pages)) return ['需要 version: 1、正确的 bookId 和 pages 数组']
  const seen = new Set()
  for (const row of value.pages) {
    if (!object(row)) { errors.push('pages 中存在无效页面'); continue }
    const page = book.pages.find(page => page.id === row.pageId)
    if (!page || !Array.isArray(row.segments)) { errors.push(`无效页面 ${row.pageId}`); continue }
    if (seen.has(row.pageId)) errors.push(`页面重复 ${row.pageId}`)
    seen.add(row.pageId)
    const ids = new Set()
    for (const segment of row.segments) {
      if (!object(segment)) { errors.push(`${row.pageId} 中存在无效片段`); continue }
      const prefix = `${row.pageId}/${segment.hotspotId}`
      if (!page.hotspots.some(h => h.id === segment.hotspotId) || ids.has(segment.hotspotId)) errors.push(`${prefix} 点读 ID 无效或重复`)
      ids.add(segment.hotspotId)
      for (const field of ['english', 'chinese']) if (typeof segment[field] !== 'string' || segment[field].length > 4000) errors.push(`${prefix} ${field} 必须是 4000 字符以内的文本`)
      if (segment.rect) {
        const { x, y, w, h } = segment.rect
        if (![x, y, w, h].every(n => Number.isFinite(n) && n >= 0 && n <= 1) || !w || !h || x + w > 1.00001 || y + h > 1.00001) errors.push(`${prefix} rect 必须是图片内 0–1 的坐标`)
      }
      if (segment.chunks !== undefined) {
        if (!Array.isArray(segment.chunks) || segment.chunks.length > 100 || !segment.chunks.every(c => object(c) && typeof c.english === 'string' && typeof c.chinese === 'string')) errors.push(`${prefix} chunks 格式错误`)
        else if (segment.chunks.length && (normalized(segment.chunks.map(c => c.english).join('')) !== normalized(segment.english || '') || normalized(segment.chunks.map(c => c.chinese).join('')) !== normalized(segment.chinese || ''))) errors.push(`${prefix} chunks 拼接后必须与英文、中文全文一致（忽略空格）`)
      }
    }
  }
  return errors
}
export function applyReaderContent(book, value) {
  const errors = validateReaderContent(value, book)
  if (errors.length) throw new Error(`绘本文本格式错误：${errors[0]}`)
  return { ...book, pages: book.pages.map(page => ({ ...page, hotspots: page.hotspots.map(hotspot => {
    const segment = value.pages.find(p => p.pageId === page.id)?.segments.find(s => s.hotspotId === hotspot.id)
    return segment ? { ...hotspot, text: segment.english.trim() || hotspot.text || '', chinese: segment.chinese.trim(), chunks: segment.chunks || [], rect: segment.rect || hotspot.rect } : hotspot
  }) })) }
}
