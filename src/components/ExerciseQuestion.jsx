import { TranslationStem } from './TranslationStem.jsx'
import { lazy, Suspense, useEffect, useState } from 'react'
import { EXERCISE_TYPES, exerciseCorrectText, isChoiceExercise, isExerciseMatchCorrect } from '../lib/exerciseTypes'
import { playWord } from './WordSpeaker'
import ExerciseRecording from './ExerciseRecording'
import ReadAloudPanel from './ReadAloudPanel'
import ExerciseEnglishKeyboard, { exerciseBlankCount } from './ExerciseEnglishKeyboard'
import RecordingPrompt from './RecordingPrompt'
import { ExerciseAnsweredStem, ExerciseChoiceLetter } from './ExerciseAnswerMark'
import { exerciseFillAnswers } from '../lib/exerciseAnswerPresentation'

const TranslationExercise = lazy(() => import('./TranslationExercise.jsx'))

function shuffledIndices(length) {
  const indices = Array.from({ length }, (_, i) => i)
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[indices[i], indices[j]] = [indices[j], indices[i]]
  }
  // A fresh sorting question should require moving at least one block.
  if (length > 1 && indices.every((n, i) => n === i)) indices.push(indices.shift())
  return indices
}

export function ExerciseSpeaker({ text }) {
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const speak = async () => {
    setPlaying(true); setError('')
    try { await playWord({ spelling: text }) }
    catch (error) { setError(error?.message || '暂无朗读音频') }
    finally { setPlaying(false) }
  }
  return <><button type="button" className="practice-speaker" aria-label="朗读句子" disabled={playing} onClick={speak}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" /></svg>
  </button>{error && <small role="status">{error}</small>}</>
}

// All renderers submit through the same callback; storage, progress and review
// scheduling stay in ExerciseCenter/store and never leak into question content.
export default function ExerciseQuestion({ question: q, selected, result, busy, onSubmit, onNext, last = false, initialDraft, onDraftChange }) {
  const [translationAssessment, setTranslationAssessment] = useState(null)
  const [assessment, setAssessment] = useState(null)
  const [recordingActive, setRecordingActive] = useState(false)
  const [order, setOrder] = useState(() => initialDraft?.order || [])
  const [pool] = useState(() => initialDraft?.pool || shuffledIndices(q.tokens?.length || 0))
  const [rightOrder] = useState(() => initialDraft?.rightOrder || shuffledIndices(q.pairs?.length || 0))
  const [activeLeft, setActiveLeft] = useState(() => initialDraft?.activeLeft ?? null)
  const [matches, setMatches] = useState(() => initialDraft?.matches || Array(q.pairs?.length || 0).fill(null))
  const [fill, setFill] = useState(() => {
    const count = exerciseBlankCount(q.stem)
    const saved = initialDraft?.fill
    const values = Array.isArray(saved) ? saved : saved == null || saved === '' ? [] : [String(saved)]
    return Array.from({ length: count }, (_, index) => values[index] || '')
  })
  useEffect(() => {
    if (q.questionType !== 'translation') onDraftChange?.({ order, pool, rightOrder, activeLeft, matches, fill })
  }, [order, pool, rightOrder, activeLeft, matches, fill, onDraftChange])
  const answered = selected != null
  const locked = busy || answered
  const definition = EXERCISE_TYPES[q.questionType] || EXERCISE_TYPES.choice
  const matchedCount = matches.filter(n => n != null).length
  const uniqueRightOrder = rightOrder.filter((right, position) => rightOrder.findIndex(index => q.pairs[index].right === q.pairs[right].right) === position)
  const ready = q.questionType === 'sentence_order' ? order.length === q.tokens.length
    : q.questionType === 'preposition_match' ? matchedCount === q.pairs.length
    : q.questionType === 'fill' ? fill.some(value => value.trim()) : false
  const submit = () => onSubmit(q.questionType === 'sentence_order' ? order : q.questionType === 'preposition_match' ? matches : q.questionType === 'fill' ? fill.join(' ').trim() : fill)
  const match = right => {
    if (locked || activeLeft == null) return
    setMatches(previous => previous.map((value, left) => left === activeLeft ? right : value))
    setActiveLeft(null)
  }

  return <div className={`practice-content type-${q.questionType}`}>
    <div className="practice-question-meta"><span>{definition.label}</span><span>第 {q.setQuestionNumber || 1} 题</span></div>
    <div className="practice-prompt">
      <span className="practice-avatar" aria-hidden="true">{q.questionType === 'phrase_meaning' ? 'Aa' : 'Hi'}</span>
      <div className="practice-prompt-body"><small>一起练英语</small><div className="practice-bubble">
        {q.questionType === 'recording' ? <>
          <RecordingPrompt item={q} assessment={assessment} suspended={recordingActive} />
          <ReadAloudPanel item={q} compact suspended={recordingActive} />
        </> : q.questionType === 'translation' ? <h1><TranslationStem question={q} result={translationAssessment} /></h1> : <h1><ExerciseAnsweredStem question={q} reveal={answered} /></h1>}
        {q.context && <p>{q.context}</p>}{q.readAloud === undefined && (q.questionType === 'phrase_meaning' || q.questionType === 'sentence_order') && <ExerciseSpeaker text={q.questionType === 'sentence_order' ? q.answerTokens.join(' ') : q.context || q.stem} />}</div></div>
    </div>
    {q.questionType !== 'recording' && <h2 className="practice-instruction">{q.instruction || definition.instruction}</h2>}

    {q.questionType === 'recording' && <ExerciseRecording item={q} busy={busy} answered={answered} onSubmit={onSubmit} onNext={onNext} last={last} onAssessment={setAssessment} onActivity={setRecordingActive} />}

    {q.questionType === 'translation' && <Suspense fallback={<p role="status">正在准备翻译输入框…</p>}><TranslationExercise question={q} busy={busy} answered={answered} onSubmit={onSubmit} onNext={onNext} last={last} initialDraft={initialDraft} onDraftChange={onDraftChange} onAssessment={setTranslationAssessment} /></Suspense>}

    {isChoiceExercise(q) && <div className="exercise-options practice-choices">{q.options.map((option, i) => {
      const correct = answered && q.correctIndex === i
      const wrong = answered && selected === i && !correct
      return <button type="button" className={correct ? 'answer' : wrong ? 'selected-wrong' : ''} key={i} disabled={locked} onClick={() => onSubmit(i)}><ExerciseChoiceLetter index={i} correct={correct} /><strong>{option}</strong>{correct && <i>✓</i>}{wrong && <i>×</i>}</button>
    })}</div>}

    {q.questionType === 'sentence_order' && <div className="practice-order">
      <div className="practice-answer-tray" aria-label="已拼好的句子" aria-live="polite">{!order.length && <span className="practice-placeholder">按正确顺序点击单词</span>}{order.map((token, i) => <button type="button" disabled={locked} key={token} aria-label={`移回 ${q.tokens[token]}`} onClick={() => setOrder(previous => previous.filter((_, position) => position !== i))}>{q.tokens[token]}</button>)}</div>
      <div className="practice-tray-tools"><span>{order.length} / {q.tokens.length} 个词块</span><button type="button" disabled={locked || !order.length} onClick={() => setOrder([])}>重新排列</button></div>
      <div className="practice-word-bank" aria-label="可选单词块">{pool.map(token => <button type="button" key={token} className={order.includes(token) ? 'used' : ''} disabled={locked || order.includes(token)} onClick={() => setOrder(previous => [...previous, token])}>{q.tokens[token]}</button>)}</div>
    </div>}

    {q.questionType === 'preposition_match' && <div className="practice-matching">
      <div className="practice-match-help"><span>左侧内容</span><span>右侧选项</span></div>
      {uniqueRightOrder.length < q.pairs.length && <p className="practice-match-reuse-hint">同一个右侧选项可以多次选择。</p>}
      <div className="practice-match-columns"><div>{q.pairs.map((pair, left) => <button type="button" key={left} disabled={locked} aria-pressed={activeLeft === left} className={`${activeLeft === left ? 'active' : ''} ${matches[left] != null ? 'paired' : ''} ${answered ? isExerciseMatchCorrect(q, left, matches[left]) ? 'pair-correct' : 'pair-wrong' : ''}`} onClick={() => { setActiveLeft(activeLeft === left ? null : left); setMatches(previous => previous.map((value, i) => i === left ? null : value)) }}><span>{pair.left}</span>{matches[left] != null && <b>{left + 1}</b>}</button>)}</div>
      <div>{uniqueRightOrder.map(right => {
        const pairedLefts = matches.flatMap((value, left) => value != null && q.pairs[value]?.right === q.pairs[right].right ? [left] : [])
        return <button type="button" key={right} disabled={locked || activeLeft == null} className={`${pairedLefts.length ? 'paired' : ''} ${answered && pairedLefts.length ? pairedLefts.every(left => isExerciseMatchCorrect(q, left, right)) ? 'pair-correct' : 'pair-wrong' : ''}`} onClick={() => match(right)}><span>{q.pairs[right].right}</span>{!!pairedLefts.length && <span className="practice-match-badges">{pairedLefts.map(left => <b key={left} className={answered ? isExerciseMatchCorrect(q, left, right) ? 'pair-correct' : 'pair-wrong' : ''}>{left + 1}</b>)}</span>}</button>
      })}</div></div>
      <div className="practice-tray-tools"><span aria-live="polite">已配对 {matchedCount} / {q.pairs.length}</span><button type="button" disabled={locked || !matchedCount} onClick={() => { setMatches(Array(q.pairs.length).fill(null)); setActiveLeft(null) }}>重新配对</button></div>
    </div>}

    {q.questionType === 'fill' && <form className="exercise-fill-answer" onSubmit={e => { e.preventDefault(); if (ready && !locked) submit() }}><ExerciseEnglishKeyboard id={`fill-${q.id}`} values={answered ? exerciseFillAnswers(q) : fill} onChange={setFill} answer={q.textAnswer} revealed={answered} disabled={locked} ready={ready} onSubmit={() => { if (ready && !locked) submit() }} /></form>}

    {!['recording', 'translation'].includes(q.questionType) && <div className="practice-bottom">
      {answered && <div className={`exercise-feedback ${result ? 'ok' : 'no'}`} role="status"><strong>{result ? '✓ 正确！' : '再看一看正确答案'}</strong>{!result && q.questionType === 'fill' && <span>你的答案：{fill.join(' ').trim() || '（空白）'}</span>}{!result && <span className="practice-correct-answer">{exerciseCorrectText(q)}</span>}<span>{q.explanation || (result ? '这一步完成了，继续加油。' : '记住这个搭配，稍后再试一次。')}</span></div>}
      {answered ? <button type="button" className="exercise-next practice-continue" disabled={busy} onClick={onNext}>{last ? '完成练习' : '继续'} <span aria-hidden="true">→</span></button>
        : !isChoiceExercise(q) ? <button type="button" className="practice-continue" disabled={!ready || busy} onClick={submit}>{busy ? '正在保存…' : '检查答案'}</button>
        : <p className="practice-bottom-hint">{busy ? '正在保存答案…' : '点击一个选项作答'}</p>}
    </div>}
  </div>
}
