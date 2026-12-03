import { translationAnswerText } from '../lib/translation.js'
import { useEffect, useState } from 'react'
import { getTodayExerciseMistakes } from '../store/exercises'
import { exerciseCorrectText, isTextExercise } from '../lib/exerciseTypes'
import { toStudyKey } from '../utils/date'
import { ExerciseAnsweredStem, ExerciseMistakeStatus, ExerciseReviewOptions } from './ExerciseAnswerMark'

export default function ExerciseDateMistakes({ dateKey, scope, refreshKey }) {
  const [date, setDate] = useState(dateKey)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const today = toStudyKey()
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    getTodayExerciseMistakes(date, 'all', scope).then(rows => {
      if (active) setItems(rows)
    }).catch(err => {
      if (active) setError(err?.message || String(err))
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [date, scope, refreshKey, retry])

  return <section className="exercise-activity-panel exercise-date-mistakes" aria-labelledby="exercise-date-mistakes-title" aria-busy={loading}>
    <div className="exercise-activity-heading">
      <div><span>DAILY MISTAKES</span><h2 id="exercise-date-mistakes-title">{date === today ? '今日错题' : `${date} 的错题`}</h2></div>
      <div className="exercise-mistake-date-controls">
        <label>选择日期<input type="date" aria-label="错题日期" value={date} max={today} onChange={event => {
          if (event.target.value && event.target.validity.valid) setDate(event.target.value)
        }} /></label>
        {date !== today && <button type="button" onClick={() => setDate(today)}>回到今天</button>}
      </div>
    </div>
    <p className="exercise-mistake-note">完整保留当日做错的题目，包含普通练习和错题复习，订正后仍可查看。</p>
    {loading ? <p className="exercise-activity-empty" role="status">正在读取错题记录…</p> : error ?
      <div className="exercise-dashboard-error" role="alert">错题加载失败：{error} <button type="button" onClick={() => setRetry(value => value + 1)}>重试</button></div> : <>
        <p className="exercise-mistake-count" role="status">共 {items.length} 道错题</p>
        {items.length ? <ol className="exercise-date-mistake-list">{items.map((q, index) => <li key={q.id}>
          <article>
            <div className="exercise-mistake-heading"><small>{String(index + 1).padStart(2, '0')} · {q.setName}{q.archived ? ' · 已归档' : ''}</small>
              <ExerciseMistakeStatus question={q} /></div>
            <h3><ExerciseAnsweredStem question={q} /></h3>
            {q.context && <p>{q.context}</p>}
            <ExerciseReviewOptions question={q} />
            {!!q.tokens?.length && <p>词块：{q.tokens.join(' / ')}</p>}
            {!!q.pairs?.length && <p>配对内容：{q.pairs.map(pair => `${pair.left} → ${pair.right}`).join('；')}</p>}
            <p className="exercise-mistake-answer"><b>你的答案：</b>{isTextExercise(q) ? translationAnswerText(q.attempt.text_answer) || '（空白）' : q.options?.[q.attempt.selected_option] == null ? '（选项已删除）' : `${String.fromCharCode(65 + q.attempt.selected_option)}. ${q.options[q.attempt.selected_option]}`}</p>
            <p><b>正确答案：</b>{exerciseCorrectText(q)}</p>
            <div className="exercise-mistake-explanation"><b>解析</b><p>{q.explanation || '这道题暂未提供解析。'}</p></div>
          </article>
        </li>)}</ol> : <p className="exercise-activity-empty">{date === today ? '今天' : '这一天'}暂无错题记录。</p>}
      </>}
  </section>
}
