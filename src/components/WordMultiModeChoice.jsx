import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import WordRecallOptions from './WordRecallOptions'
import WordSpeaker, { playWord } from './WordSpeaker'
import AutoFitWord from './AutoFitWord'
import { QUESTION_TYPES as TYPES } from '../lib/sketchPlanStrategy'
import { presentChoiceOptions } from '../lib/sketchChoiceBuilder'

const ENGLISH_PROMPTS = new Set([TYPES.EN_TO_CN, TYPES.EN_IMG_TO_CN])
const ENGLISH_OPTIONS = new Set([TYPES.IMG_TO_EN, TYPES.CN_TO_EN])
const RECALL_PROMPTS = {
  [TYPES.IMG_TO_EN]: '先在心里想一想对应的英文单词',
  [TYPES.CN_TO_EN]: '先在心里想一想对应的英文单词',
  [TYPES.CN_TO_IMG]: '先在心里想一想你给这个词画的图'
}

// 认读题交互：题干按题型切换（英文 / 自己的画 / 中文），保留“先回想再显示选项”、
// 答对 0.5 秒自动继续、答错显示正解后手动下一词。
export default function WordMultiModeChoice({ question, sketchMap = {}, words = [], feedback, busy, onChoose, onNext, onFeedbackReady }) {
  const options = useRef(null)
  const source = useRef(null)
  const meaning = useRef(null)
  const [nextReady, setNextReady] = useState(false)
  const type = question.questionType || TYPES.EN_TO_CN
  const word = question.word || {}
  const sketch = sketchMap[word.id] || ''
  const incorrect = feedback?.correct === false
  const answered = feedback != null
  const isImageGrid = type === TYPES.CN_TO_IMG
  const choices = presentChoiceOptions(question, { sketchMap, words: words.length ? words : [word] })

  const choose = index => {
    const text = options.current?.querySelectorAll('.meaning-option-text')[question.correctIndex]
    if (text) {
      const rect = text.getBoundingClientRect()
      source.current = { left: rect.left, top: rect.top, fontSize: parseFloat(getComputedStyle(text).fontSize) }
    }
    onChoose(index)
  }

  // 题干不是英文（看图 / 看中文）时，作答后补一次朗读，建立声音与词形的连接。
  useEffect(() => {
    if (answered || !word.spelling || !ENGLISH_PROMPTS.has(type)) return
    void playWord(word).catch(() => {})
  }, [answered, type, word])

  useEffect(() => {
    if (!answered || !word.spelling || ENGLISH_PROMPTS.has(type)) return
    void playWord(word).catch(() => {})
  }, [answered, type, word])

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
    {isImageGrid
      ? <p className="recognition-result"><span ref={meaning} className="recognition-correction-text">{word.chinese}</span></p>
      : <p className="recognition-result">
        <span ref={meaning} className="recognition-correction-text">{ENGLISH_OPTIONS.has(type) ? word.spelling : word.chinese || question.options[question.correctIndex]}</span>
        <svg className="recognition-result-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={incorrect ? 'M6 6l12 12M18 6L6 18' : 'M4 12l5 5L20 6'} />
        </svg>
      </p>}
    {sketch && <img className="recognition-answer-sketch" src={sketch} alt="你的手绘图" />}
    {ENGLISH_OPTIONS.has(type) && <small className="recognition-answer-detail">{[word.phonetic, word.chinese].filter(Boolean).join(' ')}</small>}
    <div className="recognition-next-slot">
      {incorrect ? nextReady && <button className="primary-action recognition-next" disabled={busy} onClick={onNext}>下一词 →</button>
        : <small>0.5 秒后自动继续</small>}
    </div>
  </div>

  return <>
    {ENGLISH_PROMPTS.has(type) && <>
      <div className="recognition-word"><AutoFitWord>{word.spelling}</AutoFitWord><WordSpeaker word={word} /></div><small>{word.phonetic}</small>
      {type === TYPES.EN_IMG_TO_CN && sketch && <img className="recognition-sketch" src={sketch} alt="你的手绘图" />}
    </>}
    {type === TYPES.IMG_TO_EN && <img className="recognition-sketch" src={sketch} alt="你的手绘图" />}
    {(type === TYPES.CN_TO_EN || isImageGrid) && <div className="recognition-word"><AutoFitWord>{word.chinese}</AutoFitWord></div>}
    <WordRecallOptions word={word} answered={answered} disabled={busy} prompt={RECALL_PROMPTS[type]}>
      <div ref={options} className={`meaning-options${isImageGrid ? ' image-grid' : ''}`} aria-label={isImageGrid ? '画作选项' : ENGLISH_OPTIONS.has(type) ? '英文单词选项' : '中文意思选项'}>
        {choices.map((choice, index) => <button key={choice.id} disabled={busy || answered}
          className={answered && index === question.correctIndex ? 'correct' : ''} onClick={() => choose(index)}>
          {isImageGrid
            ? <img className="meaning-option-image" src={choice.imageUrl} alt={`选项 ${index + 1}`} />
            : <><span>{String.fromCharCode(65 + index)}</span><span className="meaning-option-text">{choice.label}</span>{choice.subLabel && <small className="meaning-option-phonetic">{choice.subLabel}</small>}</>}
        </button>)}
      </div>
    </WordRecallOptions>
  </>
}
