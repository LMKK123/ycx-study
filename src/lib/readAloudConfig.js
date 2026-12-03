const WORD = /^[A-Za-z]+(?:[-'][A-Za-z]+)*$/
const LANGS = new Set(['en-US', 'zh-CN'])

export function validateReadAloudConfig(value, path = 'readAloud') {
  const errors = []
  if (value === undefined) return errors
  if (value === false) return errors
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${path} 必须是 false 或包含 segments 的对象`]
  if (!Array.isArray(value.segments)) return [`${path}.segments 必须是数组`]
  if (value.segments.length > 30) errors.push(`${path}.segments 最多 30 段`)
  const keys = new Set()
  value.segments.forEach((segment, index) => {
    const prefix = `${path}.segments[${index}]`
    if (!segment || typeof segment !== 'object' || Array.isArray(segment)) { errors.push(`${prefix} 必须是对象`); return }
    if (typeof segment.key !== 'string' || !segment.key.trim() || segment.key.length > 80) errors.push(`${prefix}.key 必须是 1–80 个字符`)
    else if (keys.has(segment.key)) errors.push(`${path}.segments 的 key 不能重复`)
    else keys.add(segment.key)
    if (typeof segment.text !== 'string' || !segment.text.trim() || segment.text.length > 2000) errors.push(`${prefix}.text 必须是 1–2000 个字符`)
    if (segment.label !== undefined && (typeof segment.label !== 'string' || segment.label.length > 120)) errors.push(`${prefix}.label 最多 120 个字符`)
    if (segment.lang !== undefined && !LANGS.has(segment.lang)) errors.push(`${prefix}.lang 仅支持 en-US 或 zh-CN`)
    if (segment.word !== undefined && (typeof segment.word !== 'string' || !WORD.test(segment.word))) errors.push(`${prefix}.word 必须是英文单词，可含连字符或撇号`)
  })
  return errors
}

export function validateAutoPlayConfig(value, readAloud, path = 'autoPlay') {
  if (value === undefined || typeof value === 'boolean') return []
  if (!Array.isArray(value) || value.some(key => typeof key !== 'string')) return [`${path} 必须是布尔值或字符串数组`]
  if (new Set(value).size !== value.length) return [`${path} 的 key 不能重复`]
  if (readAloud === undefined || readAloud === false || !Array.isArray(readAloud?.segments)) return value.length ? [`${path} 数组必须引用显式 segments 中的 key`] : []
  const keys = new Set(readAloud.segments.map(segment => segment?.key))
  return value.some(key => !keys.has(key)) ? [`${path} 数组中的 key 必须存在于显式 segments`] : []
}

export function readAloudMetadataErrors(value, path = '') {
  const read = validateReadAloudConfig(value?.readAloud, path ? `${path}.readAloud` : 'readAloud')
  const errors = [...read, ...validateAutoPlayConfig(value?.autoPlay, value?.readAloud, path ? `${path}.autoPlay` : 'autoPlay')]
  for (const key of ['instruction']) if (value?.[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > 2000)) errors.push(`${path ? `${path}.` : ''}${key} 必须是最多 2000 个字符的文字`)
  if (value?.phonetic !== undefined && (typeof value.phonetic !== 'string' || !value.phonetic.trim() || value.phonetic.length > 200)) errors.push(`${path ? `${path}.` : ''}phonetic 必须是 1–200 个字符的文字`)
  if (value?.pronunciationWord !== undefined && (typeof value.pronunciationWord !== 'string' || !WORD.test(value.pronunciationWord))) errors.push(`${path ? `${path}.` : ''}pronunciationWord 必须是英文单词，可含连字符或撇号`)
  return errors
}

export function hasReadAloudMetadata(value) {
  return value?.readAloud !== undefined || value?.autoPlay !== undefined || value?.instruction !== undefined || value?.pronunciationWord !== undefined
}
