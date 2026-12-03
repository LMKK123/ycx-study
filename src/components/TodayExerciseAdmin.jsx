import { EXERCISE_TYPES, exerciseCorrectText, isTextExercise } from '../lib/exerciseTypes'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getExerciseDayAdmin, moveDailyExercise, postponeDailyExercise, undoExercisePostponement } from '../store/dailyLearning'
import { addStudyCardToQuestion, getStudyCardLibrary, getExerciseSets, deleteExerciseQuestion, deleteExerciseStudyCard, deleteExerciseStudyWordPair, setExerciseQuestionArchived, setExerciseSetArchived } from '../store/exercises'
import { uploadMediaFiles } from '../store/tasks'
import { parseStudyWordPairs } from '../lib/exerciseImport'
import { addDays, fromKey, toKey, toStudyKey } from '../utils/date'
import DailyExercisePackageImport from './DailyExercisePackageImport'
import ExerciseStudyWords from './ExerciseStudyWords'
import './TodayExerciseAdmin.css'

function CardContent({ card, busy, onRemoveWord }) {
  return <div className="today-card-content">
    {card.caption && <strong>{card.caption}</strong>}
    {card.imageUrl && <a href={card.imageUrl} target="_blank" rel="noreferrer"><img src={card.imageUrl} alt={card.caption || '预学卡图片，点击查看原图'} /></a>}
    <ExerciseStudyWords card={card} busy={busy} onRemove={onRemoveWord} />
  </div>
}

function CardEditor({ question, library, busy, onSave, onClose }) {
  const [mode, setMode] = useState('reuse')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [caption, setCaption] = useState('')
  const [paste, setPaste] = useState('')
  const [file, setFile] = useState(null)
  const [imageUrl, setImageUrl] = useState('')
  useEffect(() => {
    if (!file) { setImageUrl(''); return }
    const url = URL.createObjectURL(file)
    setImageUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const pairs = useMemo(() => parseStudyWordPairs(paste), [paste])
  const invalid = pairs.length > 5 || pairs.some(pair => !pair.valid)
  const matches = library.filter(card => `${card.caption} ${card.setName} ${card.wordPairs?.map(pair => `${pair.left} ${pair.right} ${pair.chinese}`).join(' ')}`.toLowerCase().includes(search.toLowerCase()))
  const selected = library.find(card => card.id === selectedId)
  const save = event => {
    event.preventDefault()
    if (busy) return
    if (mode === 'reuse') {
      if (selected) onSave({ sourceCardId: selected.id })
    } else if (!invalid && (file || pairs.length)) {
      onSave({ caption, file, wordPairs: pairs.map(({ left, right, chinese }) => ({ left, right, chinese })) })
    }
  }
  return <form className="today-card-editor" onSubmit={save} aria-label="添加预学卡">
    <div className="today-editor-heading"><strong>在这道题前添加预学卡</strong><button type="button" disabled={busy} onClick={onClose}>取消</button></div>
    <p>{question.stem}</p>
    <div className="exercise-admin-mode-tabs">
      <button type="button" disabled={busy} className={mode === 'reuse' ? 'active' : ''} onClick={() => setMode('reuse')}>复用已有预学卡</button>
      <button type="button" disabled={busy} className={mode === 'new' ? 'active' : ''} onClick={() => setMode('new')}>新建预学卡</button>
    </div>
    {mode === 'reuse' ? <>
      <label>搜索已有预学卡<input value={search} disabled={busy} placeholder="按提示、单词或习题集搜索" onChange={event => setSearch(event.target.value)} /></label>
      <label>选择预学卡<select value={selectedId} disabled={busy} onChange={event => setSelectedId(event.target.value)}>
        <option value="">请选择一张预学卡</option>
        {matches.map(card => <option key={card.id} value={card.id}>{card.setName || '未命名习题集'} · {card.caption || card.wordPairs?.map(pair => `${pair.left} → ${pair.right}`).join(' / ') || '图片预学卡'}</option>)}
      </select></label>
      {!matches.length && <p>{library.length ? '没有找到匹配的预学卡。' : '还没有预学卡，可以切换到“新建预学卡”。'}</p>}
      {selected && <CardContent card={selected} />}
      <small>加入一份副本，原卡保留在原来的题目中。</small>
    </> : <>
      <label>学习提示（可选）<input value={caption} disabled={busy} onChange={event => setCaption(event.target.value)} placeholder="例如：先记住这些动词变化" /></label>
      <label>图片（可选）<input type="file" accept="image/*" disabled={busy} onChange={event => setFile(event.target.files?.[0] || null)} /></label>
      <label>单词变化（最多 5 组）<textarea value={paste} disabled={busy} onChange={event => setPaste(event.target.value)} placeholder={'become -> became | 变成、成为\ngo -> went | 去'} /></label>
      <small>每行：原形 -&gt; 变化形式 | 中文释义。图片和单词至少填写一种。</small>
      {pairs.length > 5 && <p role="alert">一张卡最多 5 组单词，请减少后再保存。</p>}
      {pairs.filter(pair => !pair.valid).map(pair => <p role="alert" key={pair.sourceRow}>第 {pair.sourceRow} 行：{pair.errors.join('；')}</p>)}
      {(imageUrl || pairs.some(pair => pair.valid)) && <CardContent card={{ caption, imageUrl, wordPairs: pairs.filter(pair => pair.valid) }} />}
    </>}
    <button className="primary-btn" disabled={busy || (mode === 'reuse' ? !selected : invalid || (!file && !pairs.length))}>{busy ? '正在保存…' : mode === 'reuse' ? '加入这道题' : '新建并加入这道题'}</button>
  </form>
}

export default function TodayExerciseAdmin({ dateKey, onChanged, onLibrary, onDeleteSet, hiddenSetIds = new Set(), deletingSets = 0 }) {
  const [daily, setDaily] = useState(null)
  const [library, setLibrary] = useState([])
  const [sets, setSets] = useState([])
  const [loading, setLoading] = useState(true)
  const [mutating, setBusy] = useState(false)
  const [savingIds, setSavingIds] = useState(new Set())
  const [reconciling, setReconciling] = useState(false)
  const pendingSchedules = useRef(new Set())
  const scheduleFailed = useRef(false)
  const scheduleVersion = useRef(0)
  const mounted = useRef(false)
  const busy = mutating || savingIds.size > 0 || reconciling || deletingSets > 0
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editingId, setEditingId] = useState(null)
  const read = useCallback(async () => {
    const [plan, cards, modules] = await Promise.all([getExerciseDayAdmin(dateKey), getStudyCardLibrary(), getExerciseSets()])
    return { plan, cards, modules }
  }, [dateKey])
  const apply = ({ plan, cards, modules }) => { setDaily(plan); setLibrary(cards); setSets(modules) }
  useEffect(() => {
    mounted.current = true
    let alive = true
    setLoading(true)
    read().then(data => { if (alive) { apply(data); setError('') } })
      .catch(err => { if (alive) setError(err?.message || String(err)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false; mounted.current = false }
  }, [read])
  const refresh = async () => {
    setLoading(true); setError(''); setNotice('')
    try { apply(await read()) } catch (err) { setError(err?.message || String(err)) }
    finally { setLoading(false) }
  }
  const mutate = async (action, message = '已保存，孩子下次进入练习时会按这个安排显示。') => {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      await action()
      apply(await read())
      setEditingId(null)
      setNotice(message)
      onChanged?.()
    } catch (err) { setError(err?.message || String(err)) }
    finally { setBusy(false) }
  }
  const schedule = async question => {
    if (mutating || loading || pendingSchedules.current.has(question.id)) return
    const undo = !!question.deferredTo
    const deferredTo = undo ? undefined : toKey(addDays(fromKey(dateKey), 1))
    const patchQuestion = value => setDaily(current => current && ({ ...current,
      questions: current.questions.map(item => item.id === question.id ? { ...item, deferredTo: value } : item)
    }))
    if (!pendingSchedules.current.size) scheduleFailed.current = false
    pendingSchedules.current.add(question.id)
    scheduleVersion.current++
    setSavingIds(new Set(pendingSchedules.current))
    setError(''); setNotice('')
    patchQuestion(deferredTo)
    try {
      if (undo) await undoExercisePostponement(dateKey, question.id)
      else await postponeDailyExercise(dateKey, question.id, { question })
    } catch (err) {
      scheduleFailed.current = true
      if (mounted.current) {
        patchQuestion(question.deferredTo)
        setError(previous => [previous, `“${question.stem}”${undo ? '撤回' : '推延'}失败，已恢复原安排：${err?.message || String(err)}`].filter(Boolean).join('\n'))
      }
    } finally {
      pendingSchedules.current.delete(question.id)
      if (mounted.current) setSavingIds(new Set(pendingSchedules.current))
    }
    if (pendingSchedules.current.size) return
    onChanged?.()
    if (!mounted.current) return
    setNotice(scheduleFailed.current ? '' : '已保存，安排已更新。')
    // Reconcile once the batch drains without hiding the list. A newer click
    // takes precedence over a refresh that was already in flight.
    const version = scheduleVersion.current
    setReconciling(true)
    try {
      const data = await read()
      if (mounted.current && version === scheduleVersion.current && !pendingSchedules.current.size) apply(data)
    } catch (err) {
      if (mounted.current && version === scheduleVersion.current) setError(previous => previous || `列表刷新失败：${err?.message || String(err)}`)
    } finally {
      if (mounted.current && version === scheduleVersion.current) setReconciling(false)
    }
  }
  const questions = (daily?.questions || []).filter(question => !hiddenSetIds.has(question.setId))
  const hiddenQuestions = new Set((daily?.questions || []).filter(question => hiddenSetIds.has(question.setId)).map(question => question.id))
  const planIds = (daily?.plan?.ids || []).filter(id => !hiddenQuestions.has(id))
  const removeQuestion = question => {
    if (busy || !window.confirm(`确定删除这道题吗？答题记录也会删除。\n${question.stem}`)) return
    mutate(() => deleteExerciseQuestion(question.id), '已删除这道题，今日安排已更新。')
  }
  const archive = async (item, isSet = false) => {
    if (busy || !today) return
    setBusy(true); setError(''); setNotice('')
    // Keep the list responsive while the selected content is saved.
    setDaily(current => current && ({ ...current, questions: current.questions.filter(question => isSet ? question.setId !== item.id : question.id !== item.id) }))
    if (isSet) setSets(current => current.filter(set => set.id !== item.id))
    try {
      await (isSet ? setExerciseSetArchived : setExerciseQuestionArchived)(item.id)
      setNotice('已归档，题库和答题记录保留，可在「题库编排」恢复。')
      onChanged?.()
    } catch (err) { setError(`归档失败：${err?.message || String(err)}`) }
    finally {
      try { apply(await read()) } catch (err) { setError(previous => previous || `列表刷新失败：${err?.message || String(err)}`) }
      setBusy(false)
    }
  }
  const removeCard = card => {
    if (busy || !window.confirm('确定删除这张预学卡吗？卡片中的单词也会删除。')) return
    mutate(() => deleteExerciseStudyCard(card.id), '已删除预学卡。')
  }
  const removeWord = (card, index) => {
    const pair = card.wordPairs[index]
    const emptyCard = card.wordPairs.length === 1 && !card.imageUrl && !card.caption
    if (busy || !window.confirm(`确定删除单词“${pair.left} → ${pair.right}”吗？${emptyCard ? '这是卡片的最后一组单词，空卡片也会删除。' : ''}`)) return
    mutate(() => deleteExerciseStudyWordPair(card.id, index, pair), '已删除单词。')
  }
  const scheduled = questions.filter(question => !question.deferredTo)
  const completed = scheduled.filter(question => question.exerciseProgress?.passed).length
  const modules = new Map(sets.filter(set => set.active && !hiddenSetIds.has(set.id)).map(set => [set.id, { ...set, questions: [] }]))
  for (const question of questions) {
    const id = question.setId || 'unassigned'
    if (!modules.has(id)) modules.set(id, { id, name: question.setName || '未命名模块', questions: [] })
    modules.get(id).questions.push(question)
  }
  const moduleList = [...modules.values()].sort((a, b) => Number(!!b.questions.length) - Number(!!a.questions.length))
  const today = dateKey === toStudyKey()
  return <section className="exercise-admin-section today-exercise-admin">
    <div className="exercise-admin-section-head"><div><h3>今日安排 · {dateKey}</h3><p>按模块查看今天的新题、复习题和逐题完成情况。未完成的题可以推到明天，也可以撤回推延。</p></div><button className="mini-btn" disabled={busy || loading} onClick={refresh}>刷新列表</button></div>
    {error && <div className="exercise-admin-error" role="alert">{error}</div>}
    {(savingIds.size > 0 || notice) && <p className="today-save-notice" role="status">{savingIds.size > 0 ? `正在后台保存 ${savingIds.size} 道题的安排，可继续推延其他题。` : notice}</p>}
    <DailyExercisePackageImport enabled={today && !busy} onImported={async result => {
      apply(await read())
      setError('')
      setNotice(`导入完成：“${result.setName}”已加入今日练习，共 ${result.imported} 道题、${result.studyCards} 张预学卡。`)
      onChanged?.()
    }} />
    {loading ? <div className="exercise-admin-loading">正在读取今日安排…</div> : <>
      <div className="exercise-admin-summary"><div><strong>{[...modules.values()].filter(module => module.questions.some(q => !q.deferredTo)).length}</strong><span>今日安排模块</span></div><div><strong>{completed} / {scheduled.length}</strong><span>已完成 / 今日习题</span></div><div><strong>{scheduled.length - completed}</strong><span>待完成</span></div><div><strong>{questions.length - scheduled.length}</strong><span>已推到明天</span></div></div>
      <p className="today-plan-note">首遍答对直接过关；答错后练到掌握进度 95% 计入完成。推延的题不计入今天待完成，预学卡随题移到明天；点击该题右侧「撤回」可恢复今天的安排。</p>
      <nav className="today-module-overview" aria-label="今日各模块安排">{moduleList.map(module => {
        const active = module.questions.filter(question => !question.deferredTo)
        const done = active.filter(question => question.exerciseProgress?.passed).length
        const deferred = module.questions.length - active.length
        return <div className="today-module-overview-card" key={module.id}><a href={`#today-module-${module.id}`}><strong>{module.name}</strong><span>{active.length ? `今日 ${active.length} 题 · 已完成 ${done} · 待完成 ${active.length - done}` : '今日暂无待做安排'}{deferred > 0 && ` · 已推延 ${deferred} 题`}</span></a><button type="button" className="mini-btn" disabled={busy || loading || !today || module.id === 'unassigned'} onClick={() => archive(module, true)}>归档习题集</button><button type="button" className="mini-btn danger" disabled={mutating || loading || !today || !onDeleteSet || module.id === 'unassigned' || module.questions.some(question => savingIds.has(question.id))} onClick={() => onDeleteSet(module)}>一键删除习题集</button></div>
      })}</nav>
      {!questions.length && <div className="exercise-admin-empty"><p>今天还没有安排题目。</p><button className="primary-btn" onClick={onLibrary}>去题库添加习题</button></div>}
      <div className="today-module-list">{moduleList.map(module => {
        const active = module.questions.filter(q => !q.deferredTo)
        const done = active.filter(q => q.exerciseProgress?.passed).length
        const deferred = module.questions.length - active.length
        return <details className="today-module" id={`today-module-${module.id}`} key={module.id} open={!!module.questions.length}>
          <summary className="today-module-heading"><div><strong>{module.name}</strong><span>{active.length ? `今日 ${active.length} 题 · 已完成 ${done} · 待完成 ${active.length - done}` : '今日暂无待做安排'}{deferred > 0 && ` · 已推延 ${deferred} 题`}</span></div><progress aria-label={`${module.name}完成进度`} max={active.length || 1} value={done} /><b>{done} / {active.length}</b></summary>
          {!module.questions.length ? <p className="today-module-empty">这个模块今天没有安排题目。</p> : <div className="today-question-list">
        {module.questions.map((question, moduleIndex) => {
          const index = planIds.indexOf(question.id)
          const cards = library.filter(card => card.active && card.targetQuestionId === question.id).sort((a, b) => a.sourceOrder - b.sourceOrder)
          const progress = question.exerciseProgress
          const done = !!progress?.passed
          const deferred = !!question.deferredTo
          return <article className={`today-question${deferred ? ' is-deferred' : ''}`} key={question.id}>
            <div className="today-question-heading"><span className="exercise-order-number">{moduleIndex + 1}</span><span>{question.kind === 'review' ? '复习题' : '新题'} · {EXERCISE_TYPES[question.questionType]?.label}</span><b className={done ? 'is-done' : ''}>{deferred ? `已推到明天 · ${question.deferredTo}` : done ? '已完成' : progress?.attempts ? '巩固中' : '待完成'}</b><div className="today-schedule-actions">{deferred ? <button disabled={mutating || savingIds.has(question.id) || !today} onClick={() => schedule(question)}>撤回</button> : <button disabled={mutating || savingIds.has(question.id) || !today || done} onClick={() => schedule(question)}>推到明天</button>}</div></div>
            <h4>{question.stem}</h4>
            {!!progress?.attempts && <p className="today-question-progress">已作答 {progress.attempts} 次 · 答错 {progress.errors} 次{done ? ' · 今日已过关' : ` · 掌握进度 ${Math.floor(progress.score)}%`}</p>}
            {!isTextExercise(question) && <ol type="A" className="today-question-options">{question.options?.map((option, i) => <li key={i}>{option}</li>)}</ol>}
            <details><summary>查看答案与解析</summary><p>答案：{exerciseCorrectText(question)}</p>{question.explanation && <p>{question.explanation}</p>}</details>
            {!!cards.length && <div className="today-attached-cards">{cards.map((card, i) => <details key={card.id}><summary>预学卡 {i + 1} · {card.caption || card.wordPairs?.map(pair => `${pair.left} → ${pair.right}`).join(' / ') || '图片预学卡'}</summary><CardContent card={card} busy={busy || !today} onRemoveWord={removeWord} /><button type="button" className="mini-btn danger" disabled={busy || !today} onClick={() => removeCard(card)}>删除预学卡</button></details>)}</div>}
            <div className="today-question-actions"><button type="button" className="mini-btn" disabled={busy || !today} onClick={() => archive(question)}>归档习题</button><button type="button" className="mini-btn danger" disabled={busy || !today} onClick={() => removeQuestion(question)}>删除习题</button></div>
            {!deferred && <div className="today-question-actions">
              {question.kind === 'new' && <><button disabled={busy || !today || index <= 0} aria-label={`上移第 ${index + 1} 题`} onClick={() => mutate(() => moveDailyExercise(dateKey, question.id, -1))}>↑ 上移</button>
              <button disabled={busy || !today || index === planIds.length - 1} aria-label={`下移第 ${index + 1} 题`} onClick={() => mutate(() => moveDailyExercise(dateKey, question.id, 1))}>↓ 下移</button></>}
              <button disabled={busy || !today} onClick={() => { setEditingId(question.id); setNotice('') }}>＋ 添加预学卡</button>
            </div>}
            {editingId === question.id && <CardEditor key={question.id} question={question} library={library.filter(card => !hiddenSetIds.has(card.setId))} busy={busy} onClose={() => setEditingId(null)} onSave={content => mutate(async () => {
              const { file, ...card } = content
              if (file) {
                const [uploaded] = await uploadMediaFiles(`exercise-study-${Date.now()}`, [file])
                card.imageUrl = uploaded.url
              }
              await addStudyCardToQuestion(question.id, card)
            })} />}
          </article>
        })}
          </div>}
        </details>
      })}</div>
    </>}
  </section>
}
