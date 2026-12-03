import { useEffect, useState } from 'react'
import { getCoursePlan, answerCourseWord } from '../store/courseWords'
import WordSpeaker from './WordSpeaker'
import WordPracticeSurface from './WordPracticeSurface'
import { spellingMatches } from '../lib/learningPlan'
import useCorrectAutoAdvance from '../hooks/useCorrectAutoAdvance'
import useAnswerFeedback from '../hooks/useAnswerFeedback'
import { AnswerFeedbackToggle, CorrectAnswerFeedback } from './AnswerFeedback'

export default function CourseWords({ dateKey, onClose }) {
  const { triggerCorrect, feedbackKey } = useAnswerFeedback()
  const [daily, setDaily] = useState(null)
  const [view, setView] = useState('home')
  const [index, setIndex] = useState(0)
  const [text, setText] = useState('')
  const [result, setResult] = useState(null)
  const [correction, setCorrection] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = async () => { const next = await getCoursePlan(dateKey); setDaily(next); return next }
  useEffect(() => { refresh().catch(e => setError(e.message)) }, [dateKey])
  const words = daily?.plan?.words || []
  const word = words[index]
  const start = () => { const pending = words.findIndex(w => !daily.plan.answers[w.id]); setIndex(Math.max(0, pending)); setView(pending < 0 ? 'summary' : pending === 0 ? 'study' : 'quiz'); setResult(null); setText('') }
  const submit = async event => {
    event.preventDefault()
    if (!text.trim() || busy || result) return
    setBusy(true); setError('')
    try { const saved = await answerCourseWord(dateKey, word.id, text, false); setResult(saved.result); if (saved.result.correct) triggerCorrect(); await refresh() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const next = () => {
    cancelAutoAdvance()
    const pending = words.findIndex(w => !daily.plan.answers[w.id])
    setResult(null); setText(''); setCorrection('')
    if (pending < 0) setView('summary')
    else { setIndex(pending); setView('quiz') }
  }
  const cancelAutoAdvance = useCorrectAutoAdvance({
    enabled: view === 'quiz' && result?.correct === true && !busy && !error,
    questionKey: `${dateKey}:${word?.id}`,
    onAdvance: next
  })
  return <div className="studio-page"><header className="studio-header"><button onClick={onClose} disabled={busy}>‹ 单词中心</button><span>课内单词 · 默写</span><div className="answer-feedback-controls"><span className="muted">独立于 55 个认读词</span><AnswerFeedbackToggle /></div></header><main className="studio-main narrow">
    {error && <div className="notice error" role="alert">{error}</div>}
    {view === 'home' && <><div className="page-intro"><div><span className="eyebrow">跟着课本，稳稳记住</span><h1>一个单元，一个单元默写。</h1><p>每天安排一个课本单元，按单元完整默写。先熟悉，再默写，订正后隔天再巩固。</p></div></div><section className="learning-overview"><div><span>今日课内默写{daily?.plan?.unitName ? ` · ${daily.plan.unitName}` : ''}</span><h2>{daily?.progress.completed || 0}<small> / {words.length} 个</small></h2></div><button className="primary-action" onClick={start} disabled={!words.length}>{daily?.progress.complete ? '查看默写结果' : '开始 / 继续默写 →'}</button></section><div className="unit-list">{daily?.units.map(unit => <article key={unit.id}><b>{unit.name}</b><span>{unit.words.length} 个词 · {daily?.plan?.unitId === unit.id ? '今日默写' : unit.active ? '已启用' : '已暂停'}</span></article>)}</div>{daily && !words.length && <div className="empty-note">今天暂无到期的课内单元。家长可在「管理 → 课内默写」导入或启用课本单元。</div>}</>}
    {view === 'study' && <><div className="session-heading"><h1>{daily?.plan?.unitName || '本单元'} · 先读一遍</h1><p>留意拼写，准备好后答案会隐藏。</p></div><div className="course-study-list">{words.filter(w => !daily.plan.answers[w.id]).map(w => <article key={w.id}><strong>{w.spelling}</strong><span>{w.chinese}</span><WordSpeaker word={w} /></article>)}</div><button className="primary-action wide" onClick={() => setView('quiz')}>准备好了，开始默写</button></>}
    {view === 'quiz' && word && <WordPracticeSurface as="section" className="recognition-quiz answer-feedback-anchor"><CorrectAnswerFeedback feedbackKey={result?.correct ? feedbackKey : null} /><span className="eyebrow">{word.unitName} · 已完成 {daily.progress.completed} / {words.length}</span><h1>{word.chinese}</h1><WordSpeaker word={word} /><form onSubmit={submit}><label className="field-label" htmlFor="course-answer">写出英文单词或短语</label><input id="course-answer" className="spelling-input" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} value={text} disabled={!!result || busy} onChange={e => setText(e.target.value)} /><button className="primary-action wide" disabled={!!result || busy || !text.trim()}>{busy ? '保存中…' : '确认答案'}</button></form>{result && <div className="answer-feedback"><b>{result.correct ? '独立默写正确！' : '看清正确拼写，再写一次。'}</b><strong className="spelling-correct">{word.spelling}</strong>{!result.correct && <input className="spelling-input" aria-label="订正拼写" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="在这里订正" value={correction} onChange={e => setCorrection(e.target.value)} />}{result.correct && <span>{daily.progress.complete ? '0.5 秒后自动查看默写结果' : '0.5 秒后自动进入下一词'}</span>}<button className="primary-action" disabled={busy || (!result.correct && !spellingMatches(correction, word.spelling))} onClick={next}>继续 →</button></div>}</WordPracticeSurface>}
    {view === 'summary' && <section className="session-summary"><span className="summary-seal">✓</span><h1>{daily?.plan?.unitName || '今天的单元'}默写完成了。</h1><p>{Object.values(daily?.plan?.answers || {}).filter(a => a.correct).length} / {words.length} 个独立写对。需要巩固的词已安排到后续计划。</p><button className="primary-action" onClick={onClose}>完成，回到单词中心</button></section>}
  </main></div>
}
