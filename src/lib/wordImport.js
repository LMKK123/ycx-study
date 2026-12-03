import readXlsxFile from 'read-excel-file/browser'

const HEADER_ALIASES = {
  spelling: ['英文', '英语', '单词', 'word', 'spelling', 'english'],
  chinese: ['中文', '中文意思', '汉语', '释义', '意思', 'meaning', 'chinese', 'definition'],
  partOfSpeech: ['词性', 'pos', 'partofspeech', 'part_of_speech'],
  phonetic: ['音标', 'ipa', 'phonetic', 'pronunciation'],
  audioUrl: ['发音', '音频', '发音地址', 'audio', 'audio_url', 'audiourl'],
  tags: ['标签', '分组', 'day', 'tags', 'tag'],
  example: ['例句', '英文例句', 'example', 'sentence'],
  exampleTranslation: ['中文译文', '例句翻译', '中文例句', 'exampleTranslation'],
  exampleMeaning: ['例句词义', '空缺词义', 'exampleMeaning']
}

function cleanHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '')
}

function getColumnMap(headerRow) {
  const map = {}
  headerRow.forEach((header, index) => {
    const cleaned = cleanHeader(header)
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.map(cleanHeader).includes(cleaned)) map[field] = index
    }
  })
  return map
}

function normalizeRow(row, map, sourceRow) {
  const value = (field) => String(row[map[field]] ?? '').trim()
  return {
    sourceRow,
    spelling: value('spelling'),
    chinese: value('chinese'),
    partOfSpeech: value('partOfSpeech'),
    phonetic: value('phonetic'),
    audioUrl: value('audioUrl'),
    tags: value('tags'),
    example: value('example'),
    exampleTranslation: value('exampleTranslation'),
    exampleMeaning: value('exampleMeaning')
  }
}

function rowsToWords(rawRows) {
  const rows = (rawRows || []).filter((row) => row.some((cell) => String(cell ?? '').trim()))
  if (!rows.length) return []

  let map = getColumnMap(rows[0])
  let start = 1
  if (map.spelling === undefined || map.chinese === undefined) {
    map = { spelling: 0, chinese: 1, partOfSpeech: 2, phonetic: 3, audioUrl: 4, tags: 5 }
    start = 0
  }
  return rows.slice(start).map((row, index) => normalizeRow(row, map, index + start + 1))
}

function parseDelimitedLine(line, separator) {
  const cells = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else quoted = !quoted
    } else if (char === separator && !quoted) {
      cells.push(current)
      current = ''
    } else current += char
  }
  cells.push(current)
  return cells
}

export function parsePastedWords(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim())
  if (!lines.length) return []
  const separator = lines.some((line) => line.includes('\t')) ? '\t' : ','
  const tabular = lines.some((line) => line.includes(separator))
  if (tabular) return rowsToWords(lines.map((line) => parseDelimitedLine(line, separator)))

  // Handy fallback for lines copied from a worksheet or PDF:
  // "pretty adj. 漂亮的" or "pretty 漂亮的".
  return lines.map((line, index) => {
    const match = line.trim().match(/^([A-Za-z][A-Za-z' -]*?)\s+(?:(n\.|v\.|adj\.|adv\.|prep\.|pron\.|conj\.|num\.|art\.|int\.)\s+)?(.+)$/i)
    return {
      sourceRow: index + 1,
      spelling: match?.[1]?.trim() || '',
      partOfSpeech: match?.[2]?.trim() || '',
      chinese: match?.[3]?.trim() || '',
      phonetic: '',
      audioUrl: '',
      tags: ''
    }
  })
}

export async function parseWordFile(file) {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.xlsx')) {
    return rowsToWords(await readXlsxFile(file))
  }
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    return parsePastedWords(await file.text())
  }
  throw new Error('请选择 .xlsx、.csv、.tsv 或 .txt 文件')
}

export function validateWordRows(rows, existingWords = []) {
  const existing = new Set(existingWords.map((word) => (
    `${String(word.spelling || '').trim().toLowerCase()}|${String(word.chinese || '').trim()}`
  )))
  const incoming = new Set()
  return (rows || []).map((row) => {
    const spelling = String(row.spelling || '').trim()
    const chinese = String(row.chinese || '').trim()
    const key = `${spelling.toLowerCase()}|${chinese}`
    const errors = []
    if (!spelling) errors.push('缺少英文')
    else if (!/^[A-Za-z][A-Za-z' -]*$/.test(spelling)) errors.push('英文格式不正确')
    if (!chinese) errors.push('缺少中文')
    if (existing.has(key) || incoming.has(key)) errors.push('重复单词')
    incoming.add(key)
    return { ...row, spelling, chinese, key, errors, valid: errors.length === 0 }
  })
}
