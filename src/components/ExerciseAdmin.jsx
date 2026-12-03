import ExerciseRecordingAnswer from './ExerciseRecordingAnswer'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createExerciseSet,
  createExerciseStudyCard,
  deleteExerciseQuestion,
  deleteExerciseSet,
  deleteExerciseStudyCard,
  deleteExerciseStudyWordPair,
  setExerciseQuestionArchived,
  setExerciseSetArchived,
  getExerciseAdminReport,
  getExerciseSets,
  getSetExerciseItems,
  importExercises,
  moveExerciseItem,
  getMistakeLeaderboard,
  setDailyReviewPlan,
  getDailyReviewPlan,
  getPreviousDaySummary
} from '../store/exercises'
import ExerciseStudyWords from './ExerciseStudyWords'
import { uploadMediaFiles } from '../store/tasks'
import {
  EXERCISE_IMPORT_EXAMPLE,
  STUDY_WORD_IMPORT_EXAMPLE,
  parseExerciseInput,
  parseStudyWordPairs,
  validateExerciseRows
} from '../lib/exerciseImport'
import { getStudyDate, toKey } from '../utils/date'
import TodayExerciseAdmin from './TodayExerciseAdmin'
import DailyExercisePackageImport from './DailyExercisePackageImport'
import ExerciseDailyReport from './ExerciseDailyReport'
import { EXERCISE_TYPES, exerciseCorrectText, isTextExercise } from '../lib/exerciseTypes'
import { ExerciseImportTools, ExerciseLivePreview, ExerciseReusePicker, ExerciseQuickForm } from './ExerciseAuthoring'
import PronunciationReport from './PronunciationReport'

function itemLabels(items) {
  let questionNumber = 0
  return items.map((item) => {
    if (item.itemType === 'question') {
      questionNumber += 1
      return `第 ${questionNumber} 题`
    }
    return `预学卡${questionNumber ? `（第 ${questionNumber} 题后）` : ''}`
  })
}

function InsertPosition({ items, value, onChange, id }) {
  const labels = itemLabels(items)
  return (
    <label className="exercise-insert-position" htmlFor={id}>
      <span>插入位置</span>
      <select id={id} value={value} onChange={(event) => onChange(Number(event.target.value))}>
        <option value={0}>放在最前面</option>
        {items.map((item, index) => (
          <option value={index + 1} key={item.id}>放在 {labels[index]} 后面</option>
        ))}
      </select>
    </label>
  )
}

function optionLabel(index, text) {
  if (index == null || index < 0) return '—'
  return `${String.fromCharCode(65 + index)}. ${text || '（选项已删除）'}`
}

function formatAttemptTime(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
  })
}

function YesterdayReview({ dateKey, onLibrary }) {
  const [error, setError] = useState('')

  const [yesterdayReport, setYesterdayReport] = useState(null)
  const [loadingYest, setLoadingYest] = useState(true)
  
  useEffect(() => {
    getPreviousDaySummary(dateKey)
      .then(setYesterdayReport)
      .catch(err => setError(err?.message || String(err)))
      .finally(() => setLoadingYest(false))
  }, [dateKey])
  
  if (error) return <div className="exercise-admin-error">{error}</div>
  if (loadingYest) return <div className="exercise-admin-loading">正在加载昨天数据…</div>
  if (!yesterdayReport || yesterdayReport.answeredOnDate === 0) {
    return <div className="exercise-admin-empty">昨天还没有答题记录哦。</div>
  }
  
  return (
    <div className="exercise-report-tabs">
      <div className="exercise-report-summary" style={{ marginBottom: '20px' }}>
        <div><strong>{yesterdayReport.answeredOnDate}</strong><span>昨日作答</span></div>
        <div><strong>{yesterdayReport.accuracyOnDate == null ? '—' : `${yesterdayReport.accuracyOnDate}%`}</strong><span>昨日正确率</span></div>
        <div><strong>{yesterdayReport.mistakeCount}</strong><span>错题总数</span></div>
      </div>
      
      <div className="exercise-attempt-list">
        {yesterdayReport.recentAttempts.filter(a => !a.isCorrect).map((attempt) => (
          <article className="exercise-attempt-row wrong" key={attempt.id}>
            <div className="attempt-time"><strong>{formatAttemptTime(attempt.answeredAt)}</strong><span>{attempt.mode === 'mistakes' ? '错题巩固' : '普通练习'}</span></div>
            <div className="attempt-main">
              <small>{attempt.setName}</small><strong>{attempt.stem}</strong>
              <p className="no">{attempt.questionType === 'recording' ? <ExerciseRecordingAnswer value={attempt.selectedText} /> : isTextExercise(attempt) ? `孩子填写：${attempt.selectedText || '（空白）'}` : `选择：${optionLabel(attempt.selectedIndex, attempt.selectedText)}`}</p>
              <p>正确答案：{attempt.questionType === 'recording' ? <ExerciseRecordingAnswer value={attempt.selectedText} /> : isTextExercise(attempt) ? attempt.correctText : optionLabel(attempt.correctIndex, attempt.correctText)}</p>
            </div>
          </article>
        ))}
      </div>
      
      {yesterdayReport.recentAttempts.filter(a => !a.isCorrect).length === 0 && (
        <div className="exercise-admin-empty">昨天全对！太棒了！🎉</div>
      )}
    </div>
  )

}

function MistakeLeaderboard({ dateKey, onLibrary }) {
  const [error, setError] = useState('')

  const [leaderboard, setLeaderboard] = useState([])
  const [loadingBoard, setLoadingBoard] = useState(true)
  const [selectedQuestions, setSelectedQuestions] = useState(new Set())
  
  useEffect(() => {
    setLoadingBoard(true)
    getMistakeLeaderboard(30)
      .then((data) => {

        setLeaderboard(data)
        setLoadingBoard(false)
      })
      .catch((err) => {
        console.error('❌ 获取错题排行榜失败:', err)
        setError(err?.message || String(err))
        setLoadingBoard(false)
      })
  }, [])
  
  const toggleSelect = (questionId) => {
    const next = new Set(selectedQuestions)
    if (next.has(questionId)) next.delete(questionId)
    else next.add(questionId)
    setSelectedQuestions(next)
  }
  
  const savePlan = async () => {
    if (selectedQuestions.size === 0) return alert('请先勾选题目')
    const confirmed = confirm(`确定将选中的 ${selectedQuestions.size} 道题设为今天的复习题吗？`)
    if (!confirmed) return
    
    setLoadingBoard(true)
    try {
      await setDailyReviewPlan(dateKey, [...selectedQuestions], 'teacher_selected')
      alert(`已设置 ${selectedQuestions.size} 道题为今日复习`)
    } catch (err) {
      alert('保存失败：' + (err?.message || String(err)))
    } finally {
      setLoadingBoard(false)
    }
  }
  
  if (error) return <div className="exercise-admin-error">{error}</div>
  if (loadingBoard) return <div className="exercise-admin-loading">正在加载排行榜…</div>
  if (!leaderboard.length) {
    return (
      <div className="exercise-admin-empty" style={{ textAlign: 'center', padding: '40px' }}>
        <div style={{ fontSize: '64px', marginBottom: '16px' }}>📝</div>
        <h3>还没有错题数据</h3>
        <p>等孩子做错题目后，排行榜会自动显示在这里。</p>
        <button 
          className="primary-btn" 
          onClick={onLibrary}
          style={{ marginTop: '20px' }}
        >
          🧩 查看题库
        </button>
      </div>
    )
  }
  
  return (
    <div>
      <div className="exercise-report-summary" style={{ marginBottom: '20px', padding: '16px' }}>
        <div><strong>{leaderboard.length}</strong><span>累计错题</span></div>
        <button 
          onClick={savePlan} 
          disabled={loadingBoard || selectedQuestions.size === 0}
          style={{ marginTop: '10px', width: '100%', maxWidth: '400px' }}
        >
          {loadingBoard ? '保存中…' : `✅ 选中 ${selectedQuestions.size} 道 → 今日复习计划`}
        </button>
      </div>
      
      <div className="exercise-tracking-list" style={{ display: 'grid', gap: '12px' }}>
        {leaderboard.map((q, index) => (
          <article className={`exercise-tracking-row is-mistake`} key={q.id} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', alignItems: 'flex-start' }}>
            <label className="checkbox-label" style={{ marginRight: '12px', flexShrink: 0 }}>
              <input 
                type="checkbox" 
                checked={selectedQuestions.has(q.id)} 
                onChange={() => toggleSelect(q.id)}
              />
              <span>#{index + 1}</span>
            </label>
            <div className="tracking-row-head">
              <span className="tracking-number">{q.setQuestionNumber || index + 1}</span>
              <div><small>{q.setName}</small><strong>{q.stem}</strong></div>
              <span className="tracking-state wrong">错题 #{q.mistakeCount}</span>
            </div>
            <div className="tracking-metrics">
              <span>错误次数 <b>{q.mistakeCount}</b></span>
              <span>最近错题 <b>{formatAttemptTime(q.lastMistakeTime)}</b></span>
            </div>
          </article>
        ))}
      </div>
    </div>
  )

}

function DailyReviewPlan({ dateKey, onLibrary }) {
  const [error, setError] = useState('')

  const [currentPlan, setCurrentPlan] = useState([])
  const [loadingPlan, setLoadingPlan] = useState(true)
  
  useEffect(() => {
    setLoadingPlan(true)
    getDailyReviewPlan(dateKey, { includeCompleted: true })
      .then(plan => {
        setCurrentPlan(plan)
        setLoadingPlan(false)
      })
      .catch(err => {
        setError(err?.message || String(err))
        setLoadingPlan(false)
      })
  }, [dateKey])
  
  if (error) return <div className="exercise-admin-error">{error}</div>
  if (loadingPlan) return <div className="exercise-admin-loading">正在加载复习计划…</div>
  if (!currentPlan.length) {
    return <div className="exercise-admin-empty">今天还没有复习计划，去「易错题排行榜」勾选一些题目吧！</div>
  }
  
  return (
    <div className="exercise-attempt-list">
      {currentPlan.map((item) => (
        <article className={`exercise-attempt-row${!item.completed ? '' : ' done'}`} key={item.id}>
          <div className="attempt-time">
            <span>📋 复习任务 · {item.reason === 'scheduled' ? '自动安排' : item.reason === 'teacher_selected' ? '老师挑选' : '手动添加'}</span>
          </div>
          <div className="attempt-main">
            <small>{item.question.setName || '习题集'}</small>
            <strong>{item.question.stem}</strong>
            <p>{EXERCISE_TYPES[item.question.questionType]?.label} · {item.question.options?.length ? `${item.question.options.length} 个选项` : ''}</p>
          </div>
          <span className="attempt-result">{item.completed ? '✅ 已完成' : '⏳ 待完成'}</span>
        </article>
      ))}
    </div>
  )

}

function ExerciseReport({ dateKey, onDateChange, onLibrary }) {
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detailTab, setDetailTab] = useState('daily')
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setReport(null)
    setError('')
    getExerciseAdminReport(dateKey)
      .then((data) => { if (alive) { setReport(data); setError('') } })
      .catch((err) => { if (alive) setError(err?.message || String(err)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [dateKey, refreshVersion])

  return (
    <div className="exercise-report">
      <section className="exercise-admin-section exercise-report-hero">
        <div className="exercise-report-head">
          <div><small>LEARNING TRACKER</small><h3>每日练习详细报告</h3><p>查看每天的完成进度、模块表现和逐题作答过程。</p></div>
          <label><span>查看日期</span><input type="date" value={dateKey} onChange={(event) => onDateChange(event.target.value)} /></label>
          <button type="button" disabled={loading} onClick={() => setRefreshVersion(value => value + 1)}>刷新报告</button>
        </div>
        {error && <div className="exercise-admin-error">⚠️ {error}</div>}
        {loading ? (
          <div className="exercise-admin-loading">正在整理孩子的答题记录…</div>
        ) : report ? (
          <div className="exercise-report-summary">
            <div><strong>{report.answeredOnDate}</strong><span>当天作答</span></div>
            <div><strong>{report.accuracyOnDate == null ? '—' : `${report.accuracyOnDate}%`}</strong><span>当天正确率</span></div>
            <div className="danger"><strong>{report.dueMistakeCount}/{report.mistakeCount}</strong><span>今日到期 / 曲线中</span></div>
            <div><strong>{report.unansweredCount}</strong><span>从未作答</span></div>
            <div><strong>{report.totalAttempts}</strong><span>累计作答</span></div>
          </div>
        ) : null}
      </section>

      {report && (
        <section className="exercise-admin-section exercise-report-details">
          <div className="exercise-report-tabs">
            <button className={detailTab === 'daily' ? 'active' : ''} onClick={() => setDetailTab('daily')}>每日详细报告</button>
            <button className={detailTab === 'questions' ? 'active' : ''} onClick={() => setDetailTab('questions')}>逐题跟踪</button>
            <button className={detailTab === 'attempts' ? 'active' : ''} onClick={() => setDetailTab('attempts')}>当天答题流水</button>
            <button className={detailTab === 'yesterday' ? 'active' : ''} onClick={() => setDetailTab('yesterday')}>昨天错题回顾</button>
            <button className={detailTab === 'leaderboard' ? 'active' : ''} onClick={() => setDetailTab('leaderboard')}>易错题排行榜</button>
            <button className={detailTab === 'plan' ? 'active' : ''} onClick={() => setDetailTab('plan')}>今日复习计划</button>
          </div>

          {detailTab === 'daily' && <ExerciseDailyReport key={dateKey} report={report.daily} />}
          {detailTab === 'questions' ? (
            report.questionTracking.length ? (
              <div className="exercise-tracking-list">
                {report.questionTracking.map((question, index) => (
                  <article className={`exercise-tracking-row${question.inMistakeSet ? ' is-mistake' : ''}`} key={question.id}>
                    <div className="tracking-row-head">
                      <span className="tracking-number">{question.setQuestionNumber || index + 1}</span>
                      <div><small>{question.setName}</small><strong>{question.stem}</strong></div>
                      <span className={`tracking-state ${question.attemptCount === 0 ? 'unanswered' : question.inMistakeSet ? 'wrong' : 'right'}`}>
                        {question.attemptCount === 0 ? '未作答' : question.inMistakeSet ? '错题集中' : '已掌握'}
                      </span>
                    </div>
                    <div className="tracking-metrics">
                      <span>作答 <b>{question.attemptCount}</b> 次</span>
                      <span>{question.questionType === 'recording' ? '录音提交' : '答对'} <b>{question.correctCount}</b> 次</span>
                      <span>累计正确率 <b>{question.accuracy == null ? '—' : `${question.accuracy}%`}</b></span>
                      <span>最近作答 <b>{formatAttemptTime(question.latestAnsweredAt)}</b></span>
                      {question.inMistakeSet && <span>错题巩固 <b>{question.mistakeDue ? '今日到期' : `${question.mistakeProgress?.nextReviewDate || '待安排'} 重做`} · 第 {question.mistakeProgress?.reviewNumber || 1}/5 次</b></span>}
                    </div>
                    {question.attemptCount > 0 && (
                      <div className="tracking-answer-detail">
                        <span className={question.latestIsCorrect ? 'selected-correct' : 'selected-wrong'}>
                          {question.questionType === 'recording' ? <ExerciseRecordingAnswer value={question.latestSelectedText} /> : isTextExercise(question)
                            ? `孩子填写：${question.latestSelectedText || '（空白）'}`
                            : `孩子选择：${optionLabel(question.latestSelectedIndex, question.latestSelectedText)}`}
                        </span>
                        {!question.latestIsCorrect && <span>正确答案：{exerciseCorrectText(question)}</span>}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : <div className="exercise-admin-empty">题库里还没有习题。</div>
          ) : detailTab === 'attempts' ? (report.recentAttempts.length ? (
            <div className="exercise-attempt-list">
              {report.recentAttempts.map((attempt) => (
                <article className={`exercise-attempt-row${attempt.isCorrect ? ' correct' : ' wrong'}`} key={attempt.id}>
                  <div className="attempt-time"><strong>{formatAttemptTime(attempt.answeredAt)}</strong><span>{attempt.mode === 'mistakes' ? '错题巩固' : '普通练习'}</span></div>
                  <div className="attempt-main">
                    <small>{attempt.setName}</small><strong>{attempt.stem}</strong>
                    <p className={attempt.isCorrect ? 'ok' : 'no'}>{attempt.questionType === 'recording' ? <ExerciseRecordingAnswer value={attempt.selectedText} /> : isTextExercise(attempt) ? `填写了：${attempt.selectedText || '（空白）'}` : `选择了：${optionLabel(attempt.selectedIndex, attempt.selectedText)}`}</p>
                    {!attempt.isCorrect && <p>正确答案：{attempt.questionType === 'recording' ? <ExerciseRecordingAnswer value={attempt.selectedText} /> : isTextExercise(attempt) ? attempt.correctText : optionLabel(attempt.correctIndex, attempt.correctText)}</p>}
                  </div>
                  <span className="attempt-result">{attempt.questionType === 'recording' ? '已提交录音' : attempt.isCorrect ? '✓ 正确' : attempt.inMistakeSet ? '已进错题集' : '已订正'}</span>
                </article>
              ))}
            </div>
          ) : <div className="exercise-admin-empty">这一天还没有答题记录。</div>) : null}

          {detailTab === 'yesterday' && <YesterdayReview key={dateKey} dateKey={dateKey} onLibrary={onLibrary} />}

          {detailTab === 'leaderboard' && <MistakeLeaderboard key={dateKey} dateKey={dateKey} onLibrary={onLibrary} />}

          {detailTab === 'plan' && <DailyReviewPlan key={dateKey} dateKey={dateKey} onLibrary={onLibrary} />}
        </section>
      )}
    </div>
  )
}

export default function ExerciseAdmin({ onChanged, dateKey = toKey(getStudyDate()), scope = 'daily' }) {
  const [adminView, setAdminView] = useState(scope === 'classroom' ? 'library' : 'today')
  const [allSets, setSets] = useState([])
  const [setDeletes, setSetDeletes] = useState({})
  const setDeletesRef = useRef({})
  const [deleteNotice, setDeleteNotice] = useState('')
  const hiddenSetIds = new Set(Object.entries(setDeletes).filter(([, job]) => job.status !== 'failed').map(([id]) => id))
  const sets = allSets.filter(set => !hiddenSetIds.has(set.id))
  const deletingSets = Object.values(setDeletes).filter(job => job.status === 'pending').length
  const [selectedSetId, setSelectedSetId] = useState('')
  const [items, setItems] = useState([])
  const [archiveFilter, setArchiveFilter] = useState('all')
  const [questionArchiveFilter, setQuestionArchiveFilter] = useState('all')
  const [archiveNotice, setArchiveNotice] = useState('')
  const [archivingIds, setArchivingIds] = useState(new Set())
  const archivingRef = useRef(new Set())
  const matchesArchive = active => archiveFilter === 'all' || (archiveFilter === 'archived' ? active === false : active !== false)
  const visibleSets = sets.filter(set => matchesArchive(set.active))
  const selectedSet = sets.find(set => set.id === selectedSetId)
  const visibleItems = items.filter(item => questionArchiveFilter === 'all' || (item.itemType === 'question' && (questionArchiveFilter === 'archived' ? item.active === false : item.active !== false)))
  const [newSetName, setNewSetName] = useState('')
  const [paste, setPaste] = useState('')
  const [excludedRows, setExcludedRows] = useState(new Set())
  const [importIndex, setImportIndex] = useState(0)
  const [imageIndex, setImageIndex] = useState(0)
  const [imageFile, setImageFile] = useState(null)
  const [imageCaption, setImageCaption] = useState('')
  const [wordPairs, setWordPairs] = useState([{ left: '', right: '', chinese: '' }])
  const [wordPairPaste, setWordPairPaste] = useState('')
  const [imagePreview, setImagePreview] = useState('')
  const [fullImage, setFullImage] = useState('')
  const [reportDate, setReportDate] = useState(() => toKey(getStudyDate()))
  const [loading, setLoading] = useState(true)
  const [editingBusy, setBusy] = useState(false)
  const busy = editingBusy || deletingSets > 0
  const [error, setError] = useState('')
  const [showFormat, setShowFormat] = useState(true)
  const imageInputRef = useRef(null)
  const itemsRequest = useRef(0)
  const questions = useMemo(() => items.filter((item) => item.itemType === 'question'), [items])
  const validWordPairs = useMemo(() => wordPairs
    .map((pair) => ({ left: pair.left.trim(), right: pair.right.trim(), chinese: pair.chinese.trim() }))
    .filter((pair) => pair.left && pair.right && pair.chinese), [wordPairs])
  const hasIncompleteWordPair = useMemo(() => wordPairs.some((pair) => {
    const hasLeft = !!pair.left.trim()
    const hasRight = !!pair.right.trim()
    const hasChinese = !!pair.chinese.trim()
    return (hasLeft || hasRight || hasChinese) && !(hasLeft && hasRight && hasChinese)
  }), [wordPairs])
  const wordPairImportPreview = useMemo(() => parseStudyWordPairs(wordPairPaste), [wordPairPaste])
  const wordPairImportInvalidCount = wordPairImportPreview.filter((pair) => !pair.valid).length
  const wordPairImportTooMany = wordPairImportPreview.length > 5
  const hasWordPairImportError = !!wordPairPaste.trim() && (wordPairImportInvalidCount > 0 || wordPairImportTooMany)

  const updateWordPairPaste = (value) => {
    setWordPairPaste(value)
    const parsed = parseStudyWordPairs(value)
    if (parsed.length > 0 && parsed.length <= 5 && parsed.every((pair) => pair.valid)) {
      setWordPairs(parsed.map(({ left, right, chinese }) => ({ left, right, chinese })))
    }
  }

  useEffect(() => {
    if (!imageFile) { setImagePreview(''); return undefined }
    const url = URL.createObjectURL(imageFile)
    setImagePreview(url)
    return () => URL.revokeObjectURL(url)
  }, [imageFile])

  const refreshSets = useCallback(async (preferredId = '', { background = false } = {}) => {
    if (!background) setLoading(true)
    try {
      const list = await getExerciseSets(scope)
      setSets(list)
      const visible = list.filter(set => !setDeletesRef.current[set.id] || setDeletesRef.current[set.id].status === 'failed')
      const nextId = preferredId || (visible.some((set) => set.id === selectedSetId) ? selectedSetId : visible[0]?.id || '')
      setSelectedSetId(nextId)
      setError('')
    } catch (err) {
      setError(err?.message || String(err))
    } finally { if (!background) setLoading(false) }
  }, [selectedSetId, scope])

  const refreshItems = useCallback(async () => {
    const request = ++itemsRequest.current
    if (!selectedSetId) { setItems([]); setImportIndex(0); setImageIndex(0); return }
    try {
      const list = await getSetExerciseItems(selectedSetId)
      if (request !== itemsRequest.current) return
      setItems(list)
      setImportIndex(list.length)
      setImageIndex(list.length)
      setError('')
    } catch (err) { if (request === itemsRequest.current) setError(err?.message || String(err)) }
  }, [selectedSetId])

  useEffect(() => { refreshSets() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (adminView === 'library') refreshItems() }, [refreshItems, adminView])

  const preview = useMemo(
    () => validateExerciseRows(parseExerciseInput(paste), questions),
    [paste, questions]
  )
  useEffect(() => { setExcludedRows(new Set()) }, [paste])
  const selectedRows = preview.filter((row, i) => !excludedRows.has(i))
  const validCount = selectedRows.filter((row) => row.valid).length
  const invalidCount = selectedRows.filter((row) => !row.valid).length
  const labels = useMemo(() => itemLabels(items), [items])
  const questionNumberById = useMemo(() => {
    const map = new Map()
    let number = 0
    items.forEach((item) => {
      if (item.itemType === 'question') { number += 1; map.set(item.id, number) }
    })
    return map
  }, [items])

  const addSet = async () => {
    if (!newSetName.trim() || busy) return
    setBusy(true)
    try {
      const id = await createExerciseSet(newSetName, '', scope)
      setArchiveFilter('all')
      setNewSetName('')
      await refreshSets(id)
      onChanged?.()
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const archive = async (item, isSet = false) => {
    const key = `${isSet ? 'set' : 'question'}:${item.id}`
    if (editingBusy || archivingRef.current.has(key)) return
    const archived = item.active !== false
    const patch = active => isSet
      ? setSets(current => current.map(set => set.id === item.id ? { ...set, active } : set))
      : setItems(current => current.map(question => question.id === item.id ? { ...question, active } : question))
    archivingRef.current.add(key)
    setArchivingIds(new Set(archivingRef.current))
    setError(''); setArchiveNotice('')
    patch(!archived)
    try {
      await (isSet ? setExerciseSetArchived : setExerciseQuestionArchived)(item.id, archived)
      setArchiveNotice(archived ? '已归档，题库和答题记录保留，暂停安排练习。' : '已恢复，将按正常规则安排练习。')
      onChanged?.()
    } catch (err) {
      patch(item.active)
      setError(`${archived ? '归档' : '恢复'}失败，已恢复原状态：${err?.message || String(err)}`)
    } finally {
      archivingRef.current.delete(key)
      setArchivingIds(new Set(archivingRef.current))
    }
  }

  const removeSet = async (selected, retry = false) => {
    if (!selected || editingBusy || setDeletesRef.current[selected.id]?.status === 'pending') return
    if (!retry && !window.confirm(`确定删除习题集“${selected.name}”吗？其中的题目、预学卡和答题记录都会删除。`)) return
    const updateJob = job => {
      setDeletesRef.current = { ...setDeletesRef.current, [selected.id]: { module: selected, ...job } }
      setSetDeletes(setDeletesRef.current)
    }
    updateJob({ status: 'pending' })
    setDeleteNotice('')
    if (selectedSetId === selected.id) {
      itemsRequest.current++
      setSelectedSetId(sets.find(set => set.id !== selected.id)?.id || '')
      setItems([])
    }
    try {
      await deleteExerciseSet(selected.id)
      updateJob({ status: 'deleted' })
      setSets(current => current.filter(set => set.id !== selected.id))
      setDeleteNotice(`已删除习题集“${selected.name}”。`)
    } catch (err) {
      updateJob({ status: err?.exerciseSetDeleted ? 'cleanup-failed' : 'failed', error: err?.message || String(err) })
    }
    if (!Object.values(setDeletesRef.current).some(job => job.status === 'pending')) {
      onChanged?.()
    }
  }

  const doImport = async () => {
    if (!selectedSetId || !validCount || busy) return
    setBusy(true)
    try {
      const result = await importExercises(selectedSetId, selectedRows, importIndex)
      setPaste('')
      await refreshItems()
      onChanged?.()
      alert(`导入完成：成功插入 ${result.imported} 道`)
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const addStudyCard = async () => {
    if (!selectedSetId || hasIncompleteWordPair || hasWordPairImportError || (!imageFile && !validWordPairs.length) || busy) return
    setBusy(true)
    try {
      const [uploaded] = imageFile
        ? await uploadMediaFiles(`exercise-study-${Date.now()}`, [imageFile])
        : []
      await createExerciseStudyCard(selectedSetId, {
        imageUrl: uploaded?.url || '',
        wordPairs: validWordPairs,
        caption: imageCaption,
        insertIndex: imageIndex
      })
      setImageFile(null)
      setImageCaption('')
      setWordPairs([{ left: '', right: '', chinese: '' }])
      setWordPairPaste('')
      if (imageInputRef.current) imageInputRef.current.value = ''
      await refreshItems()
      onChanged?.()
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const removeItem = async (item) => {
    const message = item.itemType === 'study_card' ? '确定删除这张预学卡吗？' : `确定删除这道题吗？\n${item.stem}`
    if (!window.confirm(message)) return
    setBusy(true)
    try {
      if (item.itemType === 'study_card') await deleteExerciseStudyCard(item.id)
      else await deleteExerciseQuestion(item.id)
      await refreshItems()
      onChanged?.()
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const moveItem = async (item, direction) => {
    if (busy) return
    setBusy(true)
    try {
      await moveExerciseItem(selectedSetId, item.id, direction)
      await refreshItems()
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const removeStudyWord = async (card, index) => {
    const pair = card.wordPairs[index]
    const emptyCard = card.wordPairs.length === 1 && !card.imageUrl && !card.caption
    if (busy || !window.confirm(`确定删除单词“${pair.left} → ${pair.right}”吗？${emptyCard ? '这是卡片的最后一组单词，空卡片也会删除。' : ''}`)) return
    setBusy(true)
    setError('')
    try {
      await deleteExerciseStudyWordPair(card.id, index, pair)
      await refreshItems()
      onChanged?.()
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  return (
    <div className="exercise-admin">
      {scope !== 'classroom' && <div className="exercise-admin-mode-tabs">
        <button className={adminView === 'today' ? 'active' : ''} onClick={() => setAdminView('today')}>今日安排</button>
        <button className={adminView === 'library' ? 'active' : ''} onClick={() => { setAdminView('library'); refreshSets('', { background: true }) }}>🧩 题库编排</button>
        <button className={adminView === 'report' ? 'active' : ''} onClick={() => setAdminView('report')}>📊 学习记录</button>
        <button className={adminView === 'pronunciation' ? 'active' : ''} onClick={() => setAdminView('pronunciation')}>🎙️ 朗读评分</button>
      </div>}
      {scope === 'classroom' && <div className="exercise-admin-mode-tabs">
        <button className={adminView === 'library' ? 'active' : ''} onClick={() => setAdminView('library')}>🧩 题库编排</button>
        <button className={adminView === 'pronunciation' ? 'active' : ''} onClick={() => setAdminView('pronunciation')}>🎙️ 朗读评分</button>
      </div>}

      {(deletingSets > 0 || deleteNotice) && <p className="exercise-set-delete-notice" role="status">{deletingSets > 0 ? `正在后台删除 ${deletingSets} 个习题集，可继续操作其他习题集。` : deleteNotice}</p>}
      {Object.values(setDeletes).filter(job => job.status === 'failed' || job.status === 'cleanup-failed').map(job => <div className="exercise-admin-error" role="alert" key={job.module.id}>
        <span>{job.status === 'failed' ? `“${job.module.name}”删除失败，已恢复显示：` : `“${job.module.name}”：`}{job.error}</span>
        <button className="mini-btn" disabled={editingBusy} onClick={() => removeSet(job.module, true)}>{job.status === 'failed' ? '重试删除' : '重试同步'}</button>
      </div>)}

      {adminView === 'today' ? (
        <TodayExerciseAdmin key={dateKey} dateKey={dateKey} hiddenSetIds={hiddenSetIds} deletingSets={deletingSets} onDeleteSet={removeSet} onChanged={() => { refreshSets(); onChanged?.() }} onLibrary={() => setAdminView('library')} />
      ) : adminView === 'report' ? (
        <ExerciseReport dateKey={reportDate} onDateChange={setReportDate} onLibrary={() => setAdminView('library')} />
      ) : adminView === 'pronunciation' ? (
        <PronunciationReport dateKey={dateKey} />
      ) : (
        <>
          <div className="exercise-admin-summary">
            <div><strong>{sets.length}</strong><span>练习模块</span></div>
            <div><strong>{questions.length}</strong><span>当前题数</span></div>
            <div><strong>{items.length - questions.length}</strong><span>预学卡</span></div>
          </div>

          {error && <div className="exercise-admin-error">⚠️ {error}</div>}
          {archiveNotice && <p role="status">{archiveNotice}</p>}

          {scope === 'classroom' && <DailyExercisePackageImport scope="classroom" onImported={async result => {
            setArchiveFilter('all')
            await refreshSets(result.setId)
            onChanged?.()
          }} />}

          <section className="exercise-admin-section exercise-library-card">
            <div className="exercise-admin-section-head"><div><small>STEP 1 · MODULES</small><h3>新建 / 选择练习模块</h3><p>一个模块对应一个知识点，例如“一般现在时”“日常短语”。原有习题集会直接作为模块使用。</p></div></div>
            <div className="exercise-set-create">
              <input value={newSetName} placeholder="例如：一般现在时 / 日常短语" onChange={(event) => setNewSetName(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && addSet()} />
              <button className="mini-btn save" disabled={busy || !newSetName.trim()} onClick={addSet}>＋ 新建</button>
            </div>
            <label className="exercise-archive-filter">习题集归档状态<select aria-label="习题集归档状态" value={archiveFilter} onChange={event => { setArchiveFilter(event.target.value); const next = sets.filter(set => event.target.value === 'all' || (event.target.value === 'archived' ? !set.active : set.active)); if (!next.some(set => set.id === selectedSetId)) setSelectedSetId(next[0]?.id || '') }}><option value="all">全部</option><option value="active">使用中</option><option value="archived">已归档</option></select></label>
            <p>归档后仍保留在题库，暂停今日安排、模块练习和错题复习，可随时恢复。</p>
            {loading ? <div className="exercise-admin-loading">正在读取习题集…</div> : visibleSets.length > 0 ? (
              <div className="exercise-set-picker">
                {visibleSets.map((set) => <div className="exercise-set-option" key={set.id}><button className={selectedSetId === set.id ? 'active' : ''} onClick={() => setSelectedSetId(set.id)}><span>📘</span><strong>{set.name}</strong>{!set.active && <small className="exercise-archive-badge">已归档</small>}</button><button className="mini-btn" disabled={editingBusy || archivingIds.has(`set:${set.id}`)} aria-label={`${set.active ? '归档' : '恢复'}习题集“${set.name}”`} onClick={() => archive(set, true)}>{set.active ? '归档' : '恢复'}</button><button className="mini-btn danger" disabled={editingBusy || archivingIds.has(`set:${set.id}`)} aria-label={`一键删除习题集“${set.name}”`} onClick={() => removeSet(set)}>一键删除</button></div>)}
              </div>
            ) : <div className="exercise-admin-empty">{sets.length ? '没有符合归档状态的习题集。' : '先新建一个习题集，再导入题目。'}</div>}
          </section>

          <section className="exercise-admin-section exercise-import-card">
            <div className="exercise-admin-section-head">
              <div><small>ADD QUESTIONS</small><h3>添加题目{selectedSetId ? ` · ${sets.find(set => set.id === selectedSetId)?.name || ''}` : ''}</h3></div>
              <button className="format-toggle" onClick={() => setShowFormat((value) => !value)}>{showFormat ? '收起格式' : '查看固定格式'}</button>
            </div>
            <ExerciseImportTools onText={setPaste} onError={setError} />
            <ExerciseQuickForm busy={busy} onText={setPaste} />
            {showFormat && <div className="exercise-format-box"><div><strong>统一导入格式</strong><span>支持选择题、句子排序、介词搭配、短语释义及原有填空题。使用上方按钮获取对应模板，也可以粘贴 JSON。</span></div><pre>{EXERCISE_IMPORT_EXAMPLE}</pre><button onClick={() => setPaste(EXERCISE_IMPORT_EXAMPLE)}>填入混合示例</button></div>}
            <textarea className="exercise-paste" value={paste} placeholder="把一整批固定格式的题目粘贴到这里，会自动识别…" onChange={(event) => setPaste(event.target.value)} />
            {paste.trim() && <div className={`exercise-recognition${invalidCount ? ' has-error' : ''}`}><span>自动识别 <b>{preview.length}</b> 道</span><span className="ok">可导入 {validCount}</span>{invalidCount > 0 && <span className="bad">需修改 {invalidCount}</span>}</div>}
            {preview.length > 0 && (
              <div className="exercise-inline-import">
                <InsertPosition items={items} value={importIndex} onChange={setImportIndex} id="exercise-import-position" />
                <div className="exercise-import-preview">
                  {preview.map((item, rowIndex) => <div className={`exercise-preview-row${item.valid ? '' : ' invalid'}`} key={`${item.sourceRow}-${rowIndex}`}><label><input type="checkbox" className="exercise-preview-select" aria-label={`导入第 ${rowIndex + 1} 题`} checked={!excludedRows.has(rowIndex)} onChange={() => setExcludedRows(previous => { const next = new Set(previous); if (next.has(rowIndex)) next.delete(rowIndex); else next.add(rowIndex); return next })} /><span className="exercise-preview-number">{rowIndex + 1}</span></label><div><strong>{item.stem || '（未识别到题目）'}</strong><p>{EXERCISE_TYPES[item.questionType]?.label || '未知题型'}{item.options.length ? ` · ${item.options.join(' / ')}` : ''}</p>{item.valid ? <span>答案：{exerciseCorrectText(item)}{item.explanation ? ' · 含解析' : ''}</span> : <span className="invalid-reason">{item.errors.join('；')}</span>}</div></div>)}
                </div>
                <button className="primary-btn" disabled={busy || !selectedSetId || !validCount || invalidCount > 0} onClick={doImport}>{busy ? '正在导入…' : `插入 ${validCount} 道题目`}</button>
                <ExerciseLivePreview rows={selectedRows.filter(row => row.valid)} />
              </div>
            )}
          </section>

          <ExerciseReusePicker sets={sets} targetId={selectedSetId} existing={questions} busy={busy} onError={setError} onImport={async rows => {
            setBusy(true)
            try { await importExercises(selectedSetId, rows); await refreshItems(); onChanged?.() }
            finally { setBusy(false) }
          }} />

          <section className="exercise-admin-section exercise-study-card-creator">
            <div className="exercise-admin-section-head"><div><small>PRE-LEARN CARD</small><h3>插入预学卡</h3><p>图片可以不传；可填写最多 5 组单词变化，例如 become → became。</p></div></div>
            <div className="exercise-study-card-form">
              <button className={`exercise-image-picker${imagePreview ? ' has-image' : ''}`} onClick={() => imageInputRef.current?.click()}>
                {imagePreview ? <img src={imagePreview} alt="预学图片预览" /> : <><span>🖼️</span><strong>选择图片（可选）</strong><small>也可以只填写右侧单词</small></>}
              </button>
              <div className="exercise-study-card-fields">
                <input value={imageCaption} placeholder="学习提示（可选），例如：记住这些动词变化" onChange={(event) => setImageCaption(event.target.value)} />
                <div className="exercise-word-pair-editor">
                  <div className="exercise-word-pair-title"><strong>单词变化</strong><span>{validWordPairs.length}/5 组完整</span></div>
                  <div className="exercise-word-pair-import">
                    <div><strong>快捷批量粘贴</strong><button type="button" onClick={() => updateWordPairPaste(STUDY_WORD_IMPORT_EXAMPLE)}>填入格式示例</button></div>
                    <code>每行：原形 -&gt; 变化形式 | 中文释义</code>
                    <textarea value={wordPairPaste} placeholder="become -> became | 变成、成为\ngo -> went | 去" onChange={(event) => updateWordPairPaste(event.target.value)} />
                    {wordPairPaste.trim() && (
                      <div className={`exercise-word-pair-recognition${hasWordPairImportError ? ' has-error' : ''}`}>
                        <span>自动识别 <b>{wordPairImportPreview.length}</b> 组</span>
                        {!hasWordPairImportError && <span>✓ 已自动填入下方</span>}
                        {wordPairImportTooMany && <span>一张预学卡最多 5 组</span>}
                        {wordPairImportPreview.filter((pair) => !pair.valid).map((pair) => <span key={pair.sourceRow}>第 {pair.sourceRow} 行：{pair.errors.join('；')}</span>)}
                      </div>
                    )}
                  </div>
                  {wordPairs.map((pair, pairIndex) => (
                    <div className="exercise-word-pair-input" key={pairIndex}>
                      <input value={pair.left} placeholder="become" onChange={(event) => setWordPairs((list) => list.map((entry, index) => index === pairIndex ? { ...entry, left: event.target.value } : entry))} />
                      <span>→</span>
                      <input value={pair.right} placeholder="became" onChange={(event) => setWordPairs((list) => list.map((entry, index) => index === pairIndex ? { ...entry, right: event.target.value } : entry))} />
                      {wordPairs.length > 1 && <button type="button" aria-label="删除这组单词" onClick={() => setWordPairs((list) => list.filter((_, index) => index !== pairIndex))}>×</button>}
                      <input className="exercise-word-pair-chinese" value={pair.chinese} placeholder="中文释义，例如：变成、成为" onChange={(event) => setWordPairs((list) => list.map((entry, index) => index === pairIndex ? { ...entry, chinese: event.target.value } : entry))} />
                    </div>
                  ))}
                  {wordPairs.length < 5 && <button type="button" className="exercise-add-word-pair" onClick={() => setWordPairs((list) => [...list, { left: '', right: '', chinese: '' }])}>＋ 增加一组单词</button>}
                  {hasIncompleteWordPair && <small className="exercise-word-pair-error">每组左右英文和中文释义都要填写完整。</small>}
                </div>
                <InsertPosition items={items} value={imageIndex} onChange={setImageIndex} id="exercise-image-position" />
                <button className="primary-btn" disabled={busy || hasIncompleteWordPair || hasWordPairImportError || !selectedSetId || (!imageFile && !validWordPairs.length)} onClick={addStudyCard}>{busy ? '正在添加…' : '插入预学卡'}</button>
              </div>
            </div>
            <input ref={imageInputRef} type="file" accept="image/*" hidden onChange={(event) => setImageFile(event.target.files?.[0] || null)} />
          </section>

          <section className="exercise-admin-section exercise-bank-card">
            <div className="exercise-admin-section-head"><div><small>CONTENT ORDER</small><h3>当前完整排序（{items.length} 项）</h3><p>{selectedSet?.active === false ? '此习题集已归档，整集内容暂停练习。恢复整集不会恢复单独归档的题。' : '题目和预学卡按这里的顺序练习，已归档的题及其预学卡暂停出现。'}</p></div></div>
            <label className="exercise-archive-filter">习题归档状态<select aria-label="习题归档状态" value={questionArchiveFilter} onChange={event => setQuestionArchiveFilter(event.target.value)}><option value="all">全部</option><option value="active">使用中</option><option value="archived">已归档</option></select></label>
            {visibleItems.length ? (
              <div className="exercise-order-list">
                {visibleItems.map((item) => { const index = items.findIndex(row => row.id === item.id); return item.itemType === 'study_card' ? (
                  <article className="exercise-order-row study-card" key={item.id}>
                    {item.imageUrl ? <button className="exercise-order-image" onClick={() => setFullImage(item.imageUrl)}><img src={item.imageUrl} alt="预学卡图片" /><span>放大</span></button> : <span className="exercise-order-word-icon">Aa</span>}
                    <div className="exercise-order-main"><small>PRE-LEARN · 预学卡</small><strong>{item.caption || '预学单词'}</strong><ExerciseStudyWords card={item} busy={busy} onRemove={removeStudyWord} /><p>{item.targetQuestionId ? `完成后进入第 ${questionNumberById.get(item.targetQuestionId) || '—'} 题检测` : '当前后面没有可关联的检测题'}</p></div>
                    <div className="exercise-order-actions"><button disabled={busy || index === 0} onClick={() => moveItem(item, -1)}>↑</button><button disabled={busy || index === items.length - 1} onClick={() => moveItem(item, 1)}>↓</button><button className="danger" disabled={busy} onClick={() => removeItem(item)}>删除</button></div>
                  </article>
                ) : (
                  <article className="exercise-order-row question" key={item.id}>
                    <span className="exercise-order-number">{questionNumberById.get(item.id)}</span>
                    <div className="exercise-order-main"><small>{labels[index]} · {EXERCISE_TYPES[item.questionType]?.label}{item.active === false && <span className="exercise-archive-badge">已归档</span>}</small><strong>{item.stem}</strong><p>答案：{exerciseCorrectText(item)}</p></div>
                    <div className="exercise-order-actions"><button disabled={busy || index === 0} onClick={() => moveItem(item, -1)}>↑</button><button disabled={busy || index === items.length - 1} onClick={() => moveItem(item, 1)}>↓</button><button disabled={editingBusy || archivingIds.has(`question:${item.id}`)} onClick={() => archive(item)}>{item.active === false ? '恢复习题' : '归档习题'}</button><button className="danger" disabled={busy || archivingIds.has(`question:${item.id}`)} onClick={() => removeItem(item)}>删除</button></div>
                  </article>
                )})}
              </div>
            ) : <div className="exercise-admin-empty">{items.length ? '没有符合归档状态的题目。' : '当前习题集还没有内容。'}</div>}
          </section>
        </>
      )}

      {fullImage && <div className="exercise-image-viewer" role="dialog" aria-label="图片全图预览" onClick={() => setFullImage('')}><button aria-label="关闭全图">×</button><img src={fullImage} alt="全图预览" onClick={(event) => event.stopPropagation()} /></div>}
    </div>
  )
}
