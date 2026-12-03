import { parseTranslation } from '../lib/translation.js'

export default function TranslationAnswer({ value }) {
  const result = parseTranslation(value)
  if (!result) return <span>{value || '（空白）'}</span>
  return <span className="translation-history"><span>学生译文：{result.answer}</span><span>本次翻译量：{result.wordCount} / {result.totalWords} 个英文单词 · {result.passed ? '通过' : '需重译'}{!result.overall && ' · 句子大意需检查'}</span>{!!result.missingWords?.length && <span>可能不会：{result.missingWords.map(word => word.spelling).join('、')}</span>}</span>
}
