import { useSyncExternalStore } from 'react'
import { getAnswerFeedbackMuted, setAnswerFeedbackMuted, subscribeAnswerFeedbackMuted } from '../lib/answerFeedback'
import './AnswerFeedback.css'

export function AnswerFeedbackToggle() {
  const muted = useSyncExternalStore(subscribeAnswerFeedbackMuted, getAnswerFeedbackMuted, () => false)
  const label = muted ? '开启答题音效' : '关闭答题音效'
  return <button type="button" className="answer-feedback-toggle" aria-label={label} title={label}
    aria-pressed={muted} onClick={() => { void setAnswerFeedbackMuted(!muted).catch(() => alert('声音设置未能保存，请重试。')) }}>{muted ? '🔇' : '🔊'}</button>
}

export function CorrectAnswerFeedback({ feedbackKey }) {
  return feedbackKey == null ? null : <span key={feedbackKey} className="correct-answer-pop" aria-hidden="true">✓</span>
}
