import { translationAnswerText } from '../lib/translation.js'
import TranslationSyncNotice from './TranslationSyncNotice.jsx'
import { queueTranslation } from '../store/translationOutbox.js'
import { parseTranslation } from '../lib/translation.js'
import { observeExerciseDay, initialExerciseProgress, exerciseParameters } from '../lib/exerciseKnowledge.js'
import { browserStorage } from '../lib/browserStorage.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { answerExercise, getExerciseQueue, getDailyReviewPlan, getRecentExerciseActivity, getTodayExerciseMistakes } from '../store/exercises'
import { playReadAloud } from '../lib/readAloud'
import { getDailyExercises } from '../store/dailyLearning'
import { selectExerciseRound } from '../lib/learningPlan'
import { prepareExerciseAttempt, EXERCISE_PASS_THRESHOLD } from '../lib/exerciseKnowledge'
import ExerciseDashboard from './ExerciseDashboard'
import useCorrectAutoAdvance from '../hooks/useCorrectAutoAdvance'
import useAnswerFeedback from '../hooks/useAnswerFeedback'
import { AnswerFeedbackToggle, CorrectAnswerFeedback } from './AnswerFeedback'
import ExerciseQuestion from './ExerciseQuestion'
import { ExerciseAnsweredStem, ExerciseMistakeStatus, ExerciseReviewOptions } from './ExerciseAnswerMark'
import ExerciseStudyCard from './ExerciseStudyCard'
import { exerciseModuleProgress, exerciseCorrectText, isTextExercise } from '../lib/exerciseTypes'
import './ExercisePractice.css'
import { requireCurrentUser, getCurrentUser } from '../lib/auth'
import { exerciseResumeKey, exerciseContentKey, readExerciseResume, resumeExerciseQueue } from '../lib/exerciseResume'
import { pendingExerciseRecordings, queueExerciseRecording, retryExerciseRecordings, RECORDING_SYNC_EVENT } from '../store/exerciseRecordingOutbox'

function RecordingSyncNotice({ pending }) {
  if (!pending.length) return null
  const failed = pending.filter(entry => entry.error)
  return <div className="notice" role="status">
    {failed.length ? `${failed.length} 道录音保存失败，录音已保留在本机，可继续练习。${failed[0].error}` : `${pending.length} 道录音正在后台保存，可继续练习。`}
    {failed.length > 0 && <button type="button" className="mini-btn" onClick={() => void retryExerciseRecordings()}>重试保存录音</button>}
  </div>
}

function WordPairSpeaker({ pair }) {
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')

  const speak = async () => {
    if (playing) return
    setPlaying(true); setError('')
    try {
      const result = await playReadAloud([
        { key: 'left', text: pair.left, label: pair.left },
        { key: 'right', text: pair.right, label: pair.right }
      ], `word-pair:${pair.left}:${pair.right}`, { activate: false })
      if (result.error) setError(result.results.filter(row => row.error).map(row => `${row.label}：${row.error}`).join('；'))
    } catch (error) {
      setError(error?.message || '暂无朗读音频')
    } finally { setPlaying(false) }
  }

  return (
    <><button
      type="button"
      className={`exercise-pair-speaker${playing ? ' playing' : ''}`}
      onClick={speak}
      disabled={playing}
      aria-label={`依次朗读 ${pair.left} 和 ${pair.right}`}
      title="网易有道词典发音"
    >
      {playing ? <span aria-hidden="true">•••</span> : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10 5 5.5 9H3v6h2.5l4.5 4V5Z" />
          <path d="M14 8a6 6 0 0 1 0 8M17 5a10 10 0 0 1 0 14" />
        </svg>
      )}
    </button>{error && <small role="status">{error}</small>}</>
  )
}

export default function ExerciseCenter({ dateKey, initialMode = 'practice', onClose, scope = 'daily', setId = null }) {
  const { triggerCorrect, feedbackKey } = useAnswerFeedback()
  const classroom = scope === 'classroom'
  const backLabel = classroom ? '‹ 返回题集' : '‹ 返回首页'
  const [mode, setMode] = useState(initialMode || 'practice')
  const [items, setItems] = useState([])
  const [progressQuestions, setProgressQuestions] = useState([])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState(null)
  const [result, setResult] = useState(null)
  const [view, setView] = useState(classroom ? 'quiz' : 'dashboard')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sessionCorrect, setSessionCorrect] = useState(0)
  const [sessionAttempts, setSessionAttempts] = useState(0)
  const [sessionRecorded, setSessionRecorded] = useState(0)
  const loadVersion = useRef(0)
  const [remainingDaily, setRemainingDaily] = useState(0)
  const [fullImage, setFullImage] = useState('')
  const [mistakes, setMistakes] = useState([])
  const [reviewCount, setReviewCount] = useState(0)
  const [activity, setActivity] = useState(null)
  const [activityLoading, setActivityLoading] = useState(true)
  const [activityError, setActivityError] = useState('')
  const [activeModule, setActiveModule] = useState(null)
  const [showSettings, setShowSettings] = useState(false)
  const [draft, setDraft] = useState(null)
  const [checkpointKey, setCheckpointKey] = useState(null)
  const [checkpointError, setCheckpointError] = useState('')
  const viewedCards = useRef({})
  const sessionUser = useRef(null)
  const rememberDraft = useCallback(value => setDraft(value), [])
  const [pendingRecordings, setPendingRecordings] = useState(() => pendingExerciseRecordings())
  const recordingSubmission = useRef(false)

  useEffect(() => {
    const refresh = () => setPendingRecordings(pendingExerciseRecordings())
    const retry = () => { void retryExerciseRecordings() }
    window.addEventListener(RECORDING_SYNC_EVENT, refresh)
    window.addEventListener('online', retry)
    retry()
    refresh()
    return () => {
      window.removeEventListener(RECORDING_SYNC_EVENT, refresh)
      window.removeEventListener('online', retry)
    }
  }, [])

  useEffect(() => {
    if (!checkpointKey || loading || view !== 'quiz' || !items[index] || getCurrentUser() !== sessionUser.current) return
    const current = items[index]
    let active = true
    browserStorage.setItem(checkpointKey, JSON.stringify({ version: 1,
        remaining: items.slice(index + (selected != null ? 1 : 0)).filter(candidate => candidate.itemType !== 'question' || !candidate.exerciseProgress?.passed).map(candidate => candidate.id),
        current, contentKey: exerciseContentKey(current), draft, answered: selected != null,
        viewedCards: viewedCards.current, sessionCorrect, sessionAttempts, sessionRecorded }))
      .then(() => { if (active) setCheckpointError('') })
      .catch(() => { if (active) setCheckpointError('本机记录未能保存，请保留页面后重试。已提交的答题进度仍在云端。') })
    return () => { active = false }
  }, [checkpointKey, loading, view, items, index, draft, selected, sessionCorrect, sessionAttempts, sessionRecorded])

  const loadActivity = useCallback(async () => {
    setActivityLoading(true)
    setActivityError('')
    try {
      const recent = await getRecentExerciseActivity(dateKey)
      setActivity(recent)
    } catch (err) {
      setActivityError(err?.message || String(err))
    } finally {
      setActivityLoading(false)
    }
  }, [dateKey])

  const loadOverview = useCallback(async (nextMode, version, daily = null, moduleId = null) => {
    if (classroom || moduleId) {
      const wrong = await getTodayExerciseMistakes(dateKey, ['extra', 'module'].includes(nextMode) ? 'practice' : nextMode, scope, moduleId || setId)
      if (version !== loadVersion.current) return
      setMistakes(wrong)
      setRemainingDaily(0)
      setReviewCount(0)
      return
    }
    const [remaining, wrong, reviews] = await Promise.all([
      daily || getDailyExercises(dateKey),
      getTodayExerciseMistakes(dateKey, nextMode),
      getDailyReviewPlan(dateKey)
    ])
    if (version !== loadVersion.current) return
    setRemainingDaily(remaining.progress.remaining)
    setMistakes(wrong)
    setReviewCount(reviews.length)
  }, [dateKey, classroom, scope, setId])

  const load = useCallback(async (nextMode, moduleId = null) => {
    const user = requireCurrentUser()
    const resumeKey = exerciseResumeKey(user, dateKey, scope, nextMode, moduleId || setId)
    const version = ++loadVersion.current
    setLoading(true)
    setError('')
    setMode(nextMode)
    setActiveModule(moduleId)
    setView('quiz')
    try {
      let queue = []
      let daily = null
      
      if (moduleId) {
        queue = await getExerciseQueue('practice', dateKey, { scope, setId: moduleId, includeCompleted: true })
      } else if (classroom) {
        queue = await getExerciseQueue(nextMode === 'mistakes' ? 'mistakes' : 'practice', dateKey, { scope, setId, includeScheduled: true, includeCompleted: nextMode !== 'mistakes' })
      } else if (nextMode === 'daily_review' || nextMode === 'mistakes') {
        const dailyPlan = await getDailyReviewPlan(dateKey)
        queue = dailyPlan.map(review => ({
          ...review.question,
          isFromReviewPlan: true,
          reviewAutomatic: !!review.automatic
        }))
      } else if (nextMode === 'practice') {
        daily = await getDailyExercises(dateKey)
        const unanswered = new Set((daily.plan?.ids || []).filter(id => !daily.answered.includes(id)))
        const pendingIds = [...unanswered]
        queue = (daily.plan?.items || []).filter(item => pendingIds.includes(item.id) || pendingIds.includes(item.targetQuestionId))
          .map(item => item.itemType === 'question' ? { ...item, exerciseProgress: daily.progressByQuestion[item.id] } : item)
      } else {
        const rawQueue = await getExerciseQueue(nextMode === 'extra' ? 'practice' : nextMode, dateKey, { includeScheduled: nextMode === 'mistakes' })
        const candidates = rawQueue.filter(item => item.itemType === 'question')
        if (nextMode === 'mistakes') candidates.sort((a, b) => Number(b.mistakeProgress?.due) - Number(a.mistakeProgress?.due))
        const pendingIds = selectExerciseRound(candidates).map(item => item.id)
        queue = rawQueue.filter(item => pendingIds.includes(item.id) || pendingIds.includes(item.targetQuestionId))
      }

      if (version !== loadVersion.current || getCurrentUser() !== user) return
      const queued = new Set(pendingExerciseRecordings(user).filter(entry => entry.dateKey === dateKey).map(entry => entry.question.id))
      queue = queue.map(candidate => queued.has(candidate.id) ? { ...candidate, exerciseProgress: { ...candidate.exerciseProgress, passed: true } } : candidate)
      const saved = readExerciseResume(resumeKey)
      // Explicit extra practice may repeat completed questions; normal learning resumes.
      const restored = nextMode === 'extra' ? { queue, draft: null, viewedCards: {} } : resumeExerciseQueue(queue, saved)
      const playable = restored.queue
      sessionUser.current = user
      viewedCards.current = restored.viewedCards
      setCheckpointKey(resumeKey)
      setDraft(restored.draft)
      setItems(playable.map(item => item.itemType === 'question' && !item.attemptId ? prepareExerciseAttempt(item) : item))
      // Preserve completed questions in today's segmented progress when the
      // playable queue contains only the remaining questions after a refresh.
      setProgressQuestions((daily?.plan?.items || queue).filter(item => item.itemType === 'question')
        .map(q => daily ? { ...q, exerciseProgress: daily.progressByQuestion[q.id] } : q))
      // Counts and mistake details are only needed on the empty/summary view.
      // A ready question must never wait for these additional requests.
      if (!playable.length) await loadOverview(nextMode, version, daily, moduleId)
      if (version !== loadVersion.current) return
      setIndex(0)
      setSelected(null)
      setResult(null)
      setSessionCorrect(nextMode === 'extra' ? 0 : saved?.sessionCorrect || 0)
      setSessionAttempts(nextMode === 'extra' ? 0 : saved?.sessionAttempts || 0)
      setSessionRecorded(nextMode === 'extra' ? 0 : saved?.sessionRecorded || 0)
      setView('quiz')
    } catch (err) {
      if (version !== loadVersion.current) return
      setError(err?.message || String(err))
      setItems([])
    } finally {
      if (version === loadVersion.current) setLoading(false)
    }
  }, [dateKey, loadOverview, classroom, scope, setId])

  useEffect(() => {
    if (!classroom) loadActivity()
    if (classroom || (initialMode && initialMode !== 'practice')) load(initialMode)
    return () => { loadVersion.current++ }
  }, [initialMode, load, loadActivity, classroom])

  const sessionModules = useMemo(() => exerciseModuleProgress(progressQuestions), [progressQuestions])
  const item = items[index]
  const question = item?.itemType === 'question' ? item : null
  const recordProgress = (answer) => {
    setSessionAttempts(count => count + 1)
    if (question.questionType === 'recording') setSessionRecorded(count => count + 1)
    else if (answer.correct) setSessionCorrect(count => count + 1)
    setProgressQuestions(current => current.map(q => q.id === question.id ? { ...q, exerciseProgress: answer.progress } : q))
    setItems(current => {
      const updated = current.map(candidate => candidate.itemType === 'question' && candidate.id === question.id
        ? { ...candidate, exerciseProgress: answer.progress } : candidate)
      if (!answer.progress.passed) {
        const retry = prepareExerciseAttempt({ ...question, ...(question.questionType === 'translation' ? { previousTranslation: answer.translation?.answer } : {}), exerciseProgress: answer.progress })
        // Keep retries inside their module instead of mixing them with the next module.
        const lastInModule = updated.reduce((last, candidate, i) => candidate.setId === question.setId ? i : last, index)
        updated.splice(question.questionType === 'translation' ? index + 1 : lastInModule + 1, 0, retry)
      }
      return updated
    })

  }

  const choose = async (optionIndex) => {
    if (!question || selected != null || busy) return
    if (question.questionType === 'recording') {
      if (recordingSubmission.current) return
      recordingSubmission.current = true
      const version = loadVersion.current
      setBusy(true)
      setError('')
      try {
        await queueExerciseRecording(question, optionIndex, dateKey, ['extra', 'module'].includes(mode) ? 'practice' : mode)
        if (version !== loadVersion.current || getCurrentUser() !== sessionUser.current) return
        recordProgress({ correct: true, progress: { ...question.exerciseProgress, passed: true } })
        next()
      } catch (err) {
        setError(`录音暂存失败：${err?.message || String(err)}`)
      } finally {
        recordingSubmission.current = false
        setBusy(false)
      }
      return
    }
    setBusy(true)
    setError('')
    try {
      let answer
      if (question.questionType === 'translation') {
        await queueTranslation(question, optionIndex, dateKey, ['extra', 'module'].includes(mode) ? 'practice' : mode)
        const evaluated = parseTranslation(optionIndex)
        const progress = observeExerciseDay(question.exerciseProgress || initialExerciseProgress(undefined, exerciseParameters(question)), evaluated.passed)
        if (evaluated.passed) progress.passed = true
        answer = { correct: evaluated.passed, progress, translation: evaluated }
      } else answer = await answerExercise(question, optionIndex, dateKey, ['extra', 'module'].includes(mode) ? 'practice' : mode)
      setSelected(isTextExercise(question) ? 'submitted' : answer.selectedIndex ?? optionIndex)
      setResult(answer.correct)
      if (answer.correct && question.questionType !== 'recording') triggerCorrect()
      recordProgress(answer)
    } catch (err) {
      setError(`答案保存失败：${err?.message || String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  const next = () => {
    cancelAutoAdvance()
    if (item?.itemType === 'study_card') viewedCards.current[item.id] = exerciseContentKey(item)
    setDraft(null)
    if (index < items.length - 1) {
      setIndex((current) => current + 1)
      setSelected(null)
      setResult(null)
      return
    }
    setError('')
    setView('summary')
  }
  useEffect(() => {
    if (view !== 'summary') return
    let active = true
    loadOverview(mode, loadVersion.current, null, activeModule).catch(err => {
      if (active) setError(`练习进度加载失败，请重试：${err?.message || String(err)}`)
    })
    return () => { active = false }
  }, [view, mode, loadOverview, activeModule, pendingRecordings.length])
  const cancelAutoAdvance = useCorrectAutoAdvance({
    enabled: view === 'quiz' && result === true && !loading && !busy && !error && ['choice', 'fill'].includes(question?.questionType),
    questionKey: `${dateKey}:${mode}:${item?.attemptId || item?.id}`,
    onAdvance: next
  })

  if (view === 'dashboard') {
    return <div className="exercise-page practice-redesign">
      <header className="exercise-page-header"><button className="page-back" onClick={onClose}>{backLabel}</button><span>每日练习</span><AnswerFeedbackToggle /></header>
      <TranslationSyncNotice /><RecordingSyncNotice pending={pendingRecordings} />
      <ExerciseDashboard dateKey={dateKey} activity={activity} loading={activityLoading} error={activityError} onRetry={loadActivity}
        onPractice={() => load('practice')} onMistakes={() => load('mistakes')} onDailyReview={() => load('daily_review')} />
    </div>
  }

  if (loading) {
    return <div className="exercise-page practice-redesign"><header className="exercise-page-header"><button className="page-back" onClick={onClose}>{backLabel}</button></header><div className="exercise-full-loading">🧩 正在布置习题赛场…</div></div>
  }

  if (view === 'summary') {
    const gradedAttempts = sessionAttempts - sessionRecorded
    const accuracy = gradedAttempts ? Math.round(sessionCorrect / gradedAttempts * 100) : null
    const remainingMistakes = reviewCount
    return (
      <div className="exercise-page practice-redesign">
        <header className="exercise-page-header"><button className="page-back" onClick={onClose}>{backLabel}</button><span>{classroom ? '上课练习题' : '🧩 习题闯关'}</span><i /></header>
        <main className="exercise-page-main">
          <TranslationSyncNotice /><RecordingSyncNotice pending={pendingRecordings} />
          {error && <div className="exercise-error" role="alert">{error}</div>}
          <section className="exercise-summary-card">
            <span className="exercise-summary-cup">🏆</span>
            <small>{activeModule ? '本模块已完成' : classroom ? '本轮课堂练习结束' : mode === 'practice' ? remainingDaily ? '本轮练习结束' : '每日习题已过关' : '今日错题已过关'}</small>
            <h1>{activeModule ? '模块练习完成' : classroom ? '课堂练习完成' : mode === 'practice' ? '今日错题复习总览' : '错题本复习总览'}</h1>
            {!!sessionAttempts && <div className="exercise-summary-stats"><span><b>{sessionAttempts}</b><small>本次作答</small></span>{!!sessionRecorded && <span><b>{sessionRecorded}</b><small>录音已提交</small></span>}{!!gradedAttempts && <><span><b>{sessionCorrect}</b><small>本次答对</small></span><span><b>{accuracy}%</b><small>本次正确率</small></span></>}</div>}
            {!!sessionRecorded && <p>录音题提交计完成，不计入正确率，发音由老师回听确认。</p>}
            <p>当天首遍答对直接过关；答错后继续巩固，掌握进度达到 95% 才过关。下面保留了今天的错题与解析。</p>
            <MistakeOverview items={mistakes} />
            <div className="exercise-summary-actions">
              {activeModule && <button onClick={() => load('module', activeModule)}>再练这个模块</button>}
              {activeModule && <button onClick={() => { setView('dashboard'); loadActivity() }}>选择其他模块</button>}
              {classroom && <button onClick={() => load('extra')}>再练一遍</button>}
              {mode === 'practice' && remainingDaily > 0 && <button onClick={() => load('practice')}>继续下一关 · 还剩 {remainingDaily} 题</button>}
              {!classroom && mode === 'practice' && <button disabled={!remainingMistakes} onClick={() => load('mistakes')}>我已学习，进入错题练习{!remainingMistakes && '（今日已完成）'}</button>}
              <button className="ghost" onClick={onClose}>{classroom ? '返回课堂题集' : mode === 'practice' ? '我已学习，返回主页' : '我已学习'}</button>
            </div>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className={`exercise-page practice-redesign${item?.itemType === 'study_card' ? ' study-card-active' : ''}`}>
      <header className="exercise-page-header practice-header">
        <button className="practice-circle" aria-label={classroom ? '返回题集' : '返回练习首页'} onClick={() => { cancelAutoAdvance(); if (classroom) onClose(); else { loadVersion.current++; setView('dashboard'); loadActivity() } }}>×</button>
        <span>{item?.setName || (mode === 'mistakes' ? '错题复习' : '每日练习')}</span>
        <button className="practice-circle" aria-label="练习设置" aria-expanded={showSettings} onClick={() => setShowSettings(value => !value)}>
          <svg className="practice-settings-icon" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M5 9h22M5 16h22M5 23h22" />
            <circle cx="12" cy="9" r="2.5" /><circle cx="21" cy="16" r="2.5" /><circle cx="10" cy="23" r="2.5" />
          </svg>
        </button>
        {showSettings && <div className="practice-settings"><AnswerFeedbackToggle /><small>选择题与填空题答对后自动继续，其他题型点击“继续”。</small></div>}

      </header>

      <main className="exercise-page-main">
        {error && <div className="exercise-error">{error}</div>}
        {checkpointError && <div className="exercise-error" role="alert">{checkpointError}</div>}
        {!item && error ? (
          <section className="exercise-empty-card">
            <h1>习题加载失败</h1>
            <p>请重试，加载成功后即可查看错题数量并开始练习。</p>
            <div><button onClick={() => load(mode, activeModule)}>重新加载</button><button className="ghost" onClick={onClose}>{classroom ? '返回课堂题集' : '返回首页'}</button></div>
          </section>
        ) : !item ? (
          <section className="exercise-empty-card">
            <span>{reviewCount ? '📒' : '🎉'}</span>
            <h1>{classroom ? progressQuestions.length ? '这个模块今天已完成' : '这个课堂题集还没有题目' : remainingDaily ? `今日错题练习已完成，还有 ${remainingDaily} 道习题` : reviewCount ? `今日习题已完成，还有 ${reviewCount} 道错题待练习` : '今日已完成所有练习'}</h1>
            <p>{classroom ? progressQuestions.length ? '可以返回选择其他模块，或再练一遍。' : '请在上课练习题管理中，为这个题集导入习题。' : reviewCount ? '今天的新错题和到期错题，练到过关为止。' : '今天辛苦啦！仍需巩固的题会在后续复习日出现。'}</p>
            <div>
              {classroom && progressQuestions.length > 0 && <button onClick={() => load('extra')}>再练一遍</button>}
              {reviewCount > 0 && <button onClick={() => load('mistakes')}>开始练习错题</button>}
              {remainingDaily > 0 && <button onClick={() => load('practice')}>继续每日习题</button>}
              {!!mistakes.length && <button onClick={() => setView('summary')}>查看今日错题解析</button>}
              <button className="ghost" onClick={onClose}>{classroom ? '返回课堂题集' : '返回首页'}</button>
            </div>
          </section>
        ) : (
          <>
            <div className="practice-module-progress" aria-label="各模块练习进度">{sessionModules.map(module => <div key={module.id} className={item.setId === module.id ? 'current' : ''}><div className="practice-module-track" role="progressbar" aria-label={`${module.name}进度`} aria-valuemin={0} aria-valuemax={module.total} aria-valuenow={module.completed}><i style={{ width: `${module.completed / Math.max(1, module.total) * 100}%` }} /></div><span>{module.name}<small>{module.completed}/{module.total}</small></span></div>)}</div>

            {item.itemType === 'study_card' ? (
              <ExerciseStudyCard
                key={item.id}
                item={item}
                onComplete={next}
                onOpenImage={setFullImage}
                renderWordPairSpeaker={(pair) => <WordPairSpeaker pair={pair} />}
              />
            ) : (
              <section className={`exercise-question-card answer-feedback-anchor${result === true ? ' correct' : result === false ? ' wrong' : ''}`}>
                  <CorrectAnswerFeedback feedbackKey={result === true && question.questionType !== 'recording' ? feedbackKey : null} />
                <ExerciseQuestion key={question.attemptId || question.id} question={question} selected={selected} result={result} busy={busy} onSubmit={choose} onNext={next} last={index === items.length - 1} initialDraft={draft} onDraftChange={rememberDraft} />
                {!['recording', 'translation'].includes(question.questionType) && <details className="practice-mastery-detail"><summary>本题掌握进度 · {question.exerciseProgress?.passed ? '已过关' : `${(question.exerciseProgress?.score ?? 20).toFixed(1)}%`}</summary><div className="exercise-mastery"><progress aria-label="习题掌握进度" max="100" value={question.exerciseProgress?.passed ? 100 : question.exerciseProgress?.score ?? 20} /><small>首遍答对直接过关；答错后继续巩固，掌握进度达到 {EXERCISE_PASS_THRESHOLD * 100}% 过关。</small></div></details>}
              </section>
            )}
          </>
        )}
        {/* Background save updates must not shift the active question or recording button. */}
        <TranslationSyncNotice /><RecordingSyncNotice pending={pendingRecordings} />
      </main>

      {fullImage && <div className="exercise-image-viewer" role="dialog" aria-label="图片全图预览" onClick={() => setFullImage('')}><button aria-label="关闭全图">×</button><img src={fullImage} alt="全图预览" onClick={(event) => event.stopPropagation()} /></div>}
    </div>
  )
}

function MistakeOverview({ items }) {
  if (!items.length) return <p className="notice">今天这一项全部答对，没有错题需要回顾。</p>
  return <div className="exercise-mistake-overview">{items.map((q, i) => <article key={q.id}>
    <div className="exercise-mistake-heading"><small>第 {i + 1} 题 · {q.setName}</small><ExerciseMistakeStatus question={q} /></div>
    <h2><ExerciseAnsweredStem question={q} /></h2>
    <ExerciseReviewOptions question={q} />
    <p><b>你的答案：</b>{isTextExercise(q) ? translationAnswerText(q.attempt.text_answer) : q.options[q.attempt.selected_option]}</p>
    <p><b>正确答案：</b>{exerciseCorrectText(q)}</p>
    <div className="mistake-explanation"><b>解析</b><p>{q.explanation || '这道题暂未提供解析，请结合正确答案回顾，或请老师补充。'}</p></div>
  </article>)}</div>
}
