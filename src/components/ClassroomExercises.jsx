import { useCallback, useEffect, useState } from 'react'
import { getClassroomModules, getRecentExerciseActivity } from '../store/exercises'
import { exportClassroomMistakes } from '../lib/classroomModules'
import { exerciseCorrectText } from '../lib/exerciseTypes'
import { RECORDING_SYNC_EVENT } from '../store/exerciseRecordingOutbox'
import ExerciseCenter from './ExerciseCenter'
import ExerciseDashboard from './ExerciseDashboard'

export default function ClassroomExercises({ dateKey, onClose, onImport }) {
  const [modules, setModules] = useState([])
  const [selected, setSelected] = useState(null)
  const [exportIds, setExportIds] = useState([])
  const [activity, setActivity] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [next, recent] = await Promise.all([getClassroomModules(dateKey), getRecentExerciseActivity(dateKey, 'classroom')])
      setModules(next)
      setActivity(recent)
      setExportIds(ids => ids.filter(id => next.some(m => m.id === id)))
    } catch (err) { setError(err?.message || String(err)) }
    finally { setLoading(false) }
  }, [dateKey])
  useEffect(() => {
    void refresh()
    window.addEventListener(RECORDING_SYNC_EVENT, refresh)
    return () => window.removeEventListener(RECORDING_SYNC_EVENT, refresh)
  }, [refresh])

  const download = () => {
    const data = exportClassroomMistakes(modules, exportIds, dateKey)
    if (!data.questions.length) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `课堂错题-${dateKey}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice(`已导出 ${data.modules.length} 个模块的 ${data.questions.length} 道错题。`)
  }
  const mistakeCount = modules.filter(m => exportIds.includes(m.id)).reduce((sum, m) => sum + m.mistakes.length, 0)

  if (selected) return <ExerciseCenter key={`${selected.id}:${selected.mode}`} dateKey={dateKey} initialMode={selected.mode} scope="classroom" setId={selected.id} onClose={() => { setSelected(null); void refresh() }} />

  return <div className="exercise-page practice-redesign classroom-page">
    <header className="exercise-page-header"><button className="page-back" onClick={onClose}>‹ 返回首页</button><span>上课练习题</span><button className="exercise-mode-switch" onClick={onImport}>导入习题</button></header>
    <ExerciseDashboard classroom dateKey={dateKey} activity={activity} loading={loading} error={error} onRetry={refresh}>
      <section className="classroom-modules" aria-labelledby="classroom-modules-title">
        <div className="classroom-modules-heading"><div><span className="eyebrow">MODULES</span><h2 id="classroom-modules-title">已导入的模块</h2></div><small>{modules.length} 个模块</small></div>
        <p className="classroom-stat-help">累计首答正确率 = 首次答对题数 ÷ 已作答的评分题数。未做题和录音题不计入；曾经做错的题订正后仍保留。</p>
        {!!modules.length && <div className="classroom-export-bar">
          <label><input type="checkbox" checked={exportIds.length === modules.length} onChange={event => setExportIds(event.target.checked ? modules.map(m => m.id) : [])} />全选模块</label>
          <span>已选 {exportIds.length} 个模块 · {mistakeCount} 道错题</span>
          <button onClick={download} disabled={loading || !!error || !mistakeCount}>导出所选模块错题 JSON</button>
        </div>}
        {notice && <p role="status">{notice}</p>}
        {loading ? <div className="exercise-full-loading">正在读取课堂模块…</div> : error ? null : modules.length ? <div className="classroom-set-grid">{modules.map((module, index) => <article className="classroom-set-card" key={module.id}>
          <div className="classroom-module-top"><small>LESSON {String(index + 1).padStart(2, '0')}</small><label><input type="checkbox" aria-label={`选择导出 ${module.name}`} checked={exportIds.includes(module.id)} onChange={event => setExportIds(ids => event.target.checked ? [...ids, module.id] : ids.filter(id => id !== module.id))} />导出</label></div>
          <h2>{module.name}</h2><p>{module.description || '按模块顺序练习，做错的题会继续巩固。'}</p>
          <div className="classroom-module-stats"><span><b>{module.answered}/{module.total}</b>已做题数</span><span><b>{module.accuracy === null ? '—' : `${module.accuracy}%`}</b>首答正确率</span><span><b>{module.mistakes.length}</b>曾做错题数</span></div>
          <p className="classroom-stat-detail">首次答对 {module.firstCorrect} / 已作答评分题 {module.graded}</p>
          <div className="classroom-module-actions"><button disabled={!module.total} onClick={() => setSelected({ id: module.id, mode: 'practice' })}>开始课堂练习 →</button>{module.answered > 0 && <button className="ghost" onClick={() => setSelected({ id: module.id, mode: 'extra' })}>再练一遍</button>}</div>
          <details className="classroom-mistakes"><summary>查看错题（{module.mistakes.length}）</summary>{module.mistakes.length ? <ol>{module.mistakes.map(q => <li key={q.id}>
            <strong>第 {q.number} 题 · {q.stem}</strong>
            {q.context && <p>{q.context}</p>}
            {!!q.options?.length && <ul>{q.options.map((option, i) => <li key={i}>{String.fromCharCode(65 + i)}. {option}</li>)}</ul>}
            <p>正确答案：{exerciseCorrectText(q)}</p>
            {q.explanation && <p>解析：{q.explanation}</p>}
            <small>累计答错 {q.wrongCount} 次 · {q.latest?.is_correct ? '最近一次已答对' : '最近一次仍答错'}</small>
          </li>)}</ol> : <p>{module.answered ? '这个模块还没有错题。' : '尚未作答，完成练习后会显示错题。'}</p>}</details>
        </article>)}</div> : <section className="exercise-empty-card"><h2>还没有上课练习题</h2><p>导入课堂练习包或题目 JSON 后，即可在这里选择模块。</p><button onClick={onImport}>导入上课习题</button></section>}
      </section>
    </ExerciseDashboard>
  </div>
}
