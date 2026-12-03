import { useEffect, useMemo, useState } from 'react'
import { EXERCISE_TYPES, evaluateExerciseAnswer } from '../lib/exerciseTypes'
import { EXERCISE_TYPE_EXAMPLES, validateExerciseRows } from '../lib/exerciseImport'
import { prepareExerciseAttempt } from '../lib/exerciseKnowledge'
import { getSetQuestions } from '../store/exercises'
import ExerciseQuestion from './ExerciseQuestion'
import './ExercisePractice.css'

export function ExerciseImportTools({ onText, onError }) {
  const readFile = async event => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('题目文件请控制在 2 MB 以内。')
      onText(await file.text())
    } catch (error) { onError(error.message) }
    finally { event.target.value = '' }
  }
  return <><p className="exercise-author-note">先选择上方的目标模块。点击题型填入模板，修改后直接导入；也支持 AI 生成的 JSON 和 TXT 文件。</p><div className="exercise-author-tools">{Object.entries(EXERCISE_TYPE_EXAMPLES).map(([type, text]) => <button type="button" key={type} onClick={() => onText(text)}>＋ {EXERCISE_TYPES[type].label}</button>)}<label className="exercise-file-label">导入 JSON / TXT<input type="file" accept=".json,.txt,application/json,text/plain" aria-label="导入题目文件" onChange={readFile} /></label><button type="button" onClick={async () => { try { const response = await fetch('/exercise-templates/translation.example.json'); onText(await response.text()) } catch (error) { onError(error.message) } }}>＋ 句子翻译 JSON</button><a className="exercise-file-label" href="/exercise-templates/questions.example.json" download>下载 JSON 模板</a></div></>
}

export function ExerciseLivePreview({ rows }) {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState(null)
  const [result, setResult] = useState(null)
  const [previewRound, setPreviewRound] = useState(0)
  const signature = JSON.stringify(rows)
  const question = useMemo(() => rows.length ? prepareExerciseAttempt({ ...rows[Math.min(index, rows.length - 1)], id: 'preview', setQuestionNumber: Math.min(index, rows.length - 1) + 1 }) : null, [signature, index, previewRound]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSelected(null); setResult(null) }, [question?.attemptId])
  if (!question) return null
  const change = direction => { setIndex(value => (Math.min(value, rows.length - 1) + direction + rows.length) % rows.length); setPreviewRound(value => value + 1) }
  return <details className="exercise-live-preview"><summary className="exercise-preview-navigation">互动预览 · 仅用于检查题目，不保存作答</summary><div className="exercise-preview-navigation"><button type="button" disabled={rows.length < 2} onClick={() => change(-1)}>上一题</button><span>{Math.min(index, rows.length - 1) + 1} / {rows.length}</span><button type="button" disabled={rows.length < 2} onClick={() => change(1)}>下一题</button></div><div className="exercise-page practice-redesign"><ExerciseQuestion key={question.attemptId} question={question} selected={selected} result={result} busy={false} onSubmit={answer => { const evaluated = evaluateExerciseAnswer(question, answer); setSelected(typeof answer === 'number' ? answer : 'preview'); setResult(question.questionType === 'recording' ? true : evaluated.correct) }} onNext={() => { setSelected(null); setResult(null); change(1) }} /></div></details>
}

export function ExerciseReusePicker({ sets, targetId, existing, busy, onImport, onError }) {
  const [sourceId, setSourceId] = useState('')
  const [items, setItems] = useState([])
  const [selected, setSelected] = useState(new Set())
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    setItems([]); setSelected(new Set()); setError('')
    if (!sourceId || sourceId === targetId) { setLoading(false); return () => { alive = false } }
    setLoading(true)
    getSetQuestions(sourceId).then(rows => { if (alive) setItems(rows) }).catch(error => { if (alive) setError(error.message) }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [sourceId, targetId])
  const existingStems = new Set(existing.map(q => q.stem))
  const matches = items.filter(q => `${q.stem} ${EXERCISE_TYPES[q.questionType]?.label}`.toLowerCase().includes(search.toLowerCase()))
  const add = async () => {
    const rows = validateExerciseRows(items.filter(q => selected.has(q.id)), existing)
    if (rows.some(row => !row.valid)) return onError(rows.filter(q => !q.valid).map(q => q.errors.join('；')).join('\n'))
    try { await onImport(rows); setSelected(new Set()) } catch (error) { onError(error.message) }
  }
  return <section className="exercise-admin-section"><div className="exercise-admin-section-head"><div><small>BUILD YOUR MODULE</small><h3>从已有题库选题</h3><p>勾选题目，添加一份副本到当前模块。每个模块可以混合多种题型。</p></div></div><div className="exercise-reuse-controls"><select aria-label="选题来源模块" value={sourceId} disabled={busy} onChange={e => setSourceId(e.target.value)}><option value="">选择来源模块</option>{sets.filter(set => set.id !== targetId).map(set => <option key={set.id} value={set.id}>{set.name}</option>)}</select><input aria-label="搜索题目" placeholder="搜索题目或题型" value={search} onChange={e => setSearch(e.target.value)} /></div>{error && <p role="alert">读取题库失败：{error}</p>}{loading ? <p>正在读取题目…</p> : sourceId && <><div className="exercise-author-tools"><button type="button" disabled={busy} onClick={() => setSelected(new Set(matches.filter(q => !existingStems.has(q.stem)).map(q => q.id)))}>全选搜索结果</button><button type="button" disabled={busy} onClick={() => setSelected(new Set())}>清空选择</button></div><div className="exercise-reuse-list">{matches.map(q => <label key={q.id}><input type="checkbox" className="exercise-preview-select" disabled={busy || existingStems.has(q.stem)} checked={selected.has(q.id)} onChange={() => setSelected(previous => { const next = new Set(previous); if (next.has(q.id)) next.delete(q.id); else next.add(q.id); return next })} /><span>{q.stem}<small>{EXERCISE_TYPES[q.questionType]?.label}{existingStems.has(q.stem) ? ' · 当前模块已有此题' : ''}</small></span></label>)}</div>{!matches.length && <p>没有找到题目。</p>}<button type="button" className="primary-btn" disabled={busy || !targetId || !selected.size} onClick={add}>添加选中的 {selected.size} 道题到当前模块</button></>}</section>
}

// A small form for people who prefer fields to a text template.
export function ExerciseQuickForm({ busy, onText }) {
  const [type, setType] = useState('choice')
  const [stem, setStem] = useState('')
  const [content, setContent] = useState('')
  const [answer, setAnswer] = useState('')
  const [explanation, setExplanation] = useState('')
  const choice = ['choice', 'phrase_meaning'].includes(type)
  const makeText = () => {
    const lines = [`【题目】${stem}`, `【类型】${EXERCISE_TYPES[type].label}`]
    if (choice) content.split('\n').filter(s => s.trim()).forEach((s, i) => lines.push(`【${String.fromCharCode(65 + i)}】${s.trim()}`))
    if (type === 'sentence_order') lines.push(`【词块】${content}`)
    if (type === 'preposition_match') content.split('\n').filter(s => s.trim()).forEach(s => lines.push(`【配对】${s}`))
    if (!['preposition_match', 'recording'].includes(type)) lines.push(`【答案】${answer}`)
    lines.push(`【解析】${explanation}`)
    onText(lines.join('\n'))
  }
  return <details className="exercise-quick-form"><summary>逐题填写（无需记格式）</summary><label>题型<select value={type} disabled={busy} onChange={e => { setType(e.target.value); setContent(''); setAnswer('') }}>{Object.entries(EXERCISE_TYPES).filter(([value]) => value !== 'translation').map(([value, definition]) => <option key={value} value={value}>{definition.label}</option>)}</select></label><label>题目 / 中文提示<input value={stem} disabled={busy} onChange={e => setStem(e.target.value)} /></label>{!['fill', 'recording'].includes(type) && <label>{choice ? '选项（每行一个，按 A、B、C 顺序）' : type === 'sentence_order' ? '词块（用 | 分隔，重复的单词也要写出）' : '配对（每行：左侧内容 -> 右侧选项；右侧可重复）'}<textarea value={content} disabled={busy} onChange={e => setContent(e.target.value)} /></label>}{!['preposition_match', 'recording'].includes(type) && <label>{choice ? '正确选项字母，如 B' : type === 'sentence_order' ? '正确顺序（用 | 分隔）' : '答案（多个可接受答案用 | 分隔）'}<input value={answer} disabled={busy} onChange={e => setAnswer(e.target.value)} /></label>}<label>解析<input value={explanation} disabled={busy} onChange={e => setExplanation(e.target.value)} /></label><button type="button" disabled={busy || !stem.trim()} onClick={makeText}>生成到下方预览</button></details>
}
