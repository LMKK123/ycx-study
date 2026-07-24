// Parser for the fixed sentence format.
// Segment markup:  {n:text}  -> colored group n
//                  {n*:text} -> the target group to blank out (背/挖空)
// Text outside braces should only contain spaces and punctuation.

// Distinct, readable colors for aligned EN/CN segments (same group => same color).
export const SEG_COLORS = [
  '#2f8fd6', // blue
  '#2fae8f', // teal
  '#e0632f', // orange
  '#8b5cf6', // purple
  '#d6396b', // pink
  '#0ea5a3', // cyan
  '#c99700', // gold
  '#5b8c2a'  // green
]

export function colorForGroup(group) {
  if (!group) return null
  return SEG_COLORS[(group - 1) % SEG_COLORS.length]
}

const SEG_RE = /\{(\d+)(\*)?:([^}]*)\}/g

export const WORD_FORMAT_EXAMPLE = `EN: {1:He} {2:is} {3:a} {4*:hardworking} {5:student}.
CN: {1:他}{2:是}{3:一个}{4*:勤奋的}{5:学生}。
---
EN: {1:I} {2*:look forward to} {3:the school trip}.
CN: {1:我}{2*:期待}{3:这次学校旅行}。`

export const WORD_AI_PROMPT = `请把我提供的英语单词和例句整理成下面的固定格式，只输出卡片内容，不要解释，也不要使用 Markdown 代码框。

规则：
1. 每张卡片固定两行，第一行以 EN: 开头，第二行以 CN: 开头；卡片之间单独一行写 ---。
2. 把英文句子按单词或自然词组分段，每段写成 {编号:英文}；中文翻译也按对应含义分段，写成 {相同编号:中文}。
3. 英文和中文中含义对应的片段必须使用相同编号，编号从 1 开始连续排列。
4. 要背、要挖空的英文单词或词组，在编号后加一个 *；对应的中文片段也必须加 *。每张卡片只能有一组 *。
5. 所有英文单词和所有中文文字都必须放进大括号；空格和标点可以留在括号外。
6. 保留自然、完整、适合学生理解的例句和中文翻译。

格式示例：
${WORD_FORMAT_EXAMPLE}

请按此格式处理以下内容：`

// Parse a marked sentence into ordered segments.
// Each segment: { text, group: number|null, star: boolean }
export function parseSegments(str) {
  const segs = []
  let last = 0
  let m
  SEG_RE.lastIndex = 0
  while ((m = SEG_RE.exec(str)) !== null) {
    if (m.index > last) {
      segs.push({ text: str.slice(last, m.index), group: null, star: false })
    }
    segs.push({ text: m[3], group: Number(m[1]), star: !!m[2] })
    last = SEG_RE.lastIndex
  }
  if (last < str.length) {
    segs.push({ text: str.slice(last), group: null, star: false })
  }
  return segs
}

function countsByGroup(segs) {
  const counts = new Map()
  for (const seg of segs) {
    if (!seg.group) continue
    counts.set(seg.group, (counts.get(seg.group) || 0) + 1)
  }
  return counts
}

function uncoveredText(source) {
  return source.replace(SEG_RE, '').replace(/[\s.,!?;:'"“”‘’。，！？；：、—…()[\]（）-]/g, '')
}

// Validate one bilingual card before it reaches the database. Strict validation
// keeps the color alignment and both fill-in directions deterministic.
export function validateCard(en, cn) {
  const errors = []
  const enSegs = parseSegments(en)
  const cnSegs = parseSegments(cn)
  const enGroups = countsByGroup(enSegs)
  const cnGroups = countsByGroup(cnSegs)
  const enStars = enSegs.filter((s) => s.star)
  const cnStars = cnSegs.filter((s) => s.star)

  if (!en.trim() || !cn.trim()) errors.push('英文和中文都不能为空')
  if (enGroups.size === 0 || cnGroups.size === 0) errors.push('英文和中文都要使用 {编号:内容} 分段')
  if (uncoveredText(en)) errors.push('英文单词必须全部放进大括号')
  if (uncoveredText(cn)) errors.push('中文文字必须全部放进大括号')
  if (enStars.length !== 1 || cnStars.length !== 1) errors.push('英文和中文都必须且只能标记一组 *')
  if (enStars[0] && cnStars[0] && enStars[0].group !== cnStars[0].group) {
    errors.push('英文和中文的 * 必须使用相同编号')
  }

  const enIds = [...enGroups.keys()].sort((a, b) => a - b)
  const cnIds = [...cnGroups.keys()].sort((a, b) => a - b)
  if (enIds.join(',') !== cnIds.join(',')) errors.push('英文和中文的分组编号必须一一对应')
  if ([...enGroups.values(), ...cnGroups.values()].some((count) => count !== 1)) {
    errors.push('每个分组编号在英文和中文中各使用一次')
  }
  if (enIds.some((id, index) => id !== index + 1)) errors.push('分组编号要从 1 开始连续排列')
  if (enSegs.some((s) => s.group && !s.text.trim()) || cnSegs.some((s) => s.group && !s.text.trim())) {
    errors.push('分组内容不能为空')
  }

  return { valid: errors.length === 0, errors }
}

// Parse one card from raw EN / CN marked strings.
export function parseCard(en, cn) {
  const enSegs = parseSegments(en)
  const cnSegs = parseSegments(cn)

  let target = null
  const starEn = enSegs.find((s) => s.star)
  const starCn = cnSegs.find((s) => s.star)
  if (starEn) target = starEn.group
  else if (starCn) target = starCn.group
  else {
    const first = enSegs.find((s) => s.group)
    target = first ? first.group : null
  }

  const enAns = enSegs.find((s) => s.group === target)
  const cnAns = cnSegs.find((s) => s.group === target)

  return {
    enSegs,
    cnSegs,
    target,
    enAnswer: enAns ? enAns.text.trim() : '',
    cnAnswer: cnAns ? cnAns.text.trim() : ''
  }
}

// Plain full sentence (markup stripped).
export function plainText(segs) {
  return segs.map((s) => s.text).join('')
}

// Answer comparison: trim + case-insensitive for English; trim for Chinese.
export function isMatch(input, answer, chinese = false) {
  const normalize = (value) => (value || '').trim().replace(/\s+/g, ' ')
  const a = normalize(input)
  const b = normalize(answer)
  if (!a) return false
  return chinese ? a === b : a.toLowerCase() === b.toLowerCase()
}
