import { useEffect, useRef, useState } from 'react'
import { parseTranslation } from '../lib/translation.js'
import { assessTranslation } from '../lib/translationAssessment.js'
import './TranslationExercise.css'

export default function TranslationExercise({ question, busy, answered, onSubmit, onNext, last, initialDraft, onDraftChange, onAssessment }) {
  const [text, setText] = useState(initialDraft?.translation || question.previousTranslation || '')
  const [assessing, setAssessing] = useState(false), [error, setError] = useState(''), [encoded, setEncoded] = useState('')
  const controller = useRef(null), inFlight = useRef(false), cached = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])
  const result = parseTranslation(encoded)
  const submit = async () => {
    if (inFlight.current || busy || answered || !text.trim()) return
    inFlight.current = true; setAssessing(true); setError('')
    const request = new AbortController(); controller.current = request
    const timer = setTimeout(() => request.abort(), 20000)
    try {
      const value = cached.current?.text === text ? cached.current.value : await assessTranslation(question, text, request.signal)
      if (request.signal.aborted) return
      cached.current = { text, value }
      setEncoded(value); onAssessment(parseTranslation(value))
      await onSubmit(value)
    } catch (err) { if (!request.signal.aborted) setError(err.message || '评分失败，请重试'); else setError('评分超时，请重试') }
    finally { clearTimeout(timer); inFlight.current = false; setAssessing(false) }
  }
  return <div className="translation-exercise">
    <label htmlFor={`translation-${question.id}`}>你的中文翻译</label>
    <textarea id={`translation-${question.id}`} value={text} maxLength={2000} placeholder="用自己的话翻译这句话…" disabled={busy || answered || assessing} onChange={event => { setText(event.target.value); setEncoded(''); onAssessment(null); onDraftChange?.({ translation: event.target.value }) }} />
    {error && <p role="alert" className="translation-miss">{error}</p>}
    {result && <div role="status" className="translation-result">
      <div className="translation-tags">{question.translation.keywords.map(unit => <span key={unit.id} className={result.units.find(item => item.id === unit.id)?.matched ? 'translation-hit' : 'translation-miss'}>{unit.text} · {result.units.find(item => item.id === unit.id)?.matched ? '已译出' : '未译准确'}</span>)}</div>
      <p>本次翻译量：{result.wordCount} / {result.totalWords} 个英文单词</p>
      <p>{result.passed ? '✓ 通过，核心意思完整。' : !result.overall ? '请检查句子大意、主语或否定关系，再翻译一次。' : '红色部分还没表达准确，请继续翻译。'}</p>
      <small>句子成绩保留第一次翻译分，重译会单独记录。</small>
    </div>}
    {answered ? <button type="button" className="practice-continue" onClick={onNext}>{result?.passed ? last ? '完成练习' : '继续' : '继续翻译'} →</button>
      : <button type="button" className="practice-continue" disabled={!text.trim() || busy || assessing} onClick={submit}>{assessing ? '正在检查语义…' : busy ? '正在暂存…' : '检查翻译'}</button>}
  </div>
}
