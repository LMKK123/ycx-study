export * from '../../cloudbase/functions/study-translation/core.mjs'

import { parseTranslation } from '../../cloudbase/functions/study-translation/core.mjs'
export function translationAnswerText(value) {
  const result = parseTranslation(value)
  return result ? `${result.answer}（翻译量 ${result.wordCount}/${result.totalWords} 词，${result.passed ? '通过' : '需重译'}）` : value
}
