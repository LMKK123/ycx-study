import { useLayoutEffect, useRef, useState } from 'react'
import WordRecallOptions from './WordRecallOptions'

export default function WordRecognitionChoices({ question, feedback, busy, onChoose, onNext, onFeedbackReady }) {
  const options = useRef(null)
  const source = useRef(null)
  const meaning = useRef(null)
  const [nextReady, setNextReady] = useState(false)
  const incorrect = feedback?.correct === false
  const answered = feedback != null

  const choose = index => {
    const text = options.current?.querySelectorAll('.meaning-option-text')[question.correctIndex]
    if (text) {
      const rect = text.getBoundingClientRect()
      source.current = { left: rect.left, top: rect.top, fontSize: parseFloat(getComputedStyle(text).fontSize) }
    }
    onChoose(index)
  }

  useLayoutEffect(() => {
    if (!answered) return
    let cancelled = false
    let timer
    let animation
    const revealNext = () => {
      if (cancelled) return
      onFeedbackReady?.(true)
      if (incorrect) timer = window.setTimeout(() => setNextReady(true), 500)
    }
    const target = meaning.current
    const origin = source.current
    if (target && origin && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const rect = target.getBoundingClientRect()
      const scale = origin.fontSize / parseFloat(getComputedStyle(target).fontSize)
      animation = target.animate([
        { transform: `translate(${origin.left - rect.left}px, ${origin.top - rect.top}px) scale(${scale})` },
        { transform: 'translate(0, 0) scale(1)' },
      ], { duration: 360, easing: 'cubic-bezier(.22, 1, .36, 1)' })
      animation.finished.then(revealNext, () => {})
    } else revealNext()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      animation?.cancel()
    }
  }, [answered, incorrect, onFeedbackReady])

  if (answered) return <div className={`recognition-correction ${incorrect ? 'is-incorrect' : 'is-correct'}`} role="status">
    <span className="recognition-feedback-label">{incorrect ? '正确答案是：' : '回答正确：'}</span>
    <p className="recognition-result">
      <span ref={meaning} className="recognition-correction-text">{question.word?.chinese || question.options[question.correctIndex]}</span>
      <svg className="recognition-result-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={incorrect ? 'M6 6l12 12M18 6L6 18' : 'M4 12l5 5L20 6'} />
      </svg>
    </p>
    <div className="recognition-next-slot">
      {incorrect ? nextReady && <button className="primary-action recognition-next" disabled={busy} onClick={onNext}>下一词 →</button>
        : <small>0.5 秒后自动继续</small>}
    </div>
  </div>

  return <WordRecallOptions word={question.word} answered={!!feedback} disabled={busy}>
    <div ref={options} className="meaning-options" aria-label="中文意思选项">
      {question.options.map((option, index) => <button key={index} disabled={busy || !!feedback}
        className={feedback && index === question.correctIndex ? 'correct' : ''} onClick={() => choose(index)}>
        <span>{String.fromCharCode(65 + index)}</span><span className="meaning-option-text">{option}</span>
      </button>)}
    </div>
  </WordRecallOptions>
}
