import { useEffect, useRef, useState } from 'react'
import { answerTwoPassWord } from '../store/twoPassWords'
import { getDailyWords, getCachedDailyWords, startWordGroup, prefetchWordGroup, setLightWordDay } from '../store/dailyLearning'
import { getWordInsights } from '../store/wordInsights'
import { getGrowth } from '../store/growth'
import { WORD_GROUP_SIZE } from '../lib/learningPlan'
import { appendGroupRetries, isPendingDailyWordQuestion, passedWordIds, wordStudyRounds } from '../lib/dailyWordPractice'
import { planProgress } from '../lib/learningPlan'
import { cacheWordGroup, wordSyncStatus, kickWordSync } from '../store/wordAnswerOutbox'
import WordPracticeSurface from './WordPracticeSurface'
import WordMultiModeChoice from './WordMultiModeChoice'
import WordSketchPad from './WordSketchPad'
import CourseWords from './CourseWords'
import WordLearningOverview from './WordLearningOverview'
import { toStudyKey } from '../utils/date'
import useCorrectAutoAdvance from '../hooks/useCorrectAutoAdvance'
import useAnswerFeedback from '../hooks/useAnswerFeedback'
import { AnswerFeedbackToggle } from './AnswerFeedback'
import { SparkCelebration } from './WordSpark'
import { hasWordSpark, wordSparkStats } from '../lib/wordSpark'
import WordMatchingGame from './WordMatchingGame'
import './ExercisePractice.css'
import './WordLearningUI.css'
import { DEFAULT_WORD_STUDY_MODE, getWordsNeedingSketch, normalizeWordStudyMode, getPlanConfig } from '../lib/sketchPlanStrategy'
import { applySketchQuestionTypes } from '../lib/dailyWordPractice'
import { loadWordSketches, saveWordSketchLocal, sketchSyncStatus, kickSketchSync } from '../store/wordSketchOutbox'

export default function LearningWords({ dateKey, initialMode, onClose }) {
  const { triggerCorrect, triggerIncorrect } = useAnswerFeedback()
  const [daily, setDaily] = useState(() => getCachedDailyWords(dateKey))
  const [view, setView] = useState(initialMode === 'course' ? 'course' : 'home')
  const [session, setSession] = useState(null)
  const [sparkCelebration, setSparkCelebration] = useState(null)
  const [index, setIndex] = useState(0)
  const [group, setGroup] = useState(0)
  const [studyRound, setStudyRound] = useState(0)
  const [feedback, setFeedback] = useState(null)
  const [feedbackReady, setFeedbackReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sync, setSync] = useState(() => wordSyncStatus())
  const [sketchSync, setSketchSync] = useState(() => sketchSyncStatus())
  const [sketchMap, setSketchMap] = useState({})
  const [studyMode, setStudyMode] = useState(DEFAULT_WORD_STUDY_MODE)
  const lock = useRef(false)
  const [error, setError] = useState('')
  const [insights, setInsights] = useState(null)
  const [insightsError, setInsightsError] = useState('')
  const [insightsLoading, setInsightsLoading] = useState(true)
  const insightsRequest = useRef(0)
  const refresh = async (fresh = false) => setDaily(await getDailyWords(dateKey, { fresh }))
  useEffect(() => { refresh().catch(e => setError(e.message)) }, [dateKey])
  useEffect(() => {
    getGrowth().then(state => setStudyMode(normalizeWordStudyMode(state.wordStudyMode))).catch(() => {})
  }, [])
  useEffect(() => {
    // Update the overview between groups. A cloud read never replaces an active quiz.
    if (view !== 'home') return
    const update = () => {
      const cached = getCachedDailyWords(dateKey)
      if (cached) setDaily(cached)
    }
    const changed = event => { if (event.detail.date === dateKey) update() }
    update()
    window.addEventListener('study-word-day-changed', changed)
    window.addEventListener('study-word-sync-changed', update)
    return () => {
      window.removeEventListener('study-word-day-changed', changed)
      window.removeEventListener('study-word-sync-changed', update)
    }
  }, [dateKey, view])
  useEffect(() => {
    if (view === 'quiz' && session?.id) void prefetchWordGroup(dateKey, group + 1)
  }, [dateKey, view, session?.id, group])
  useEffect(() => {
    const changed = () => setSync(wordSyncStatus())
    window.addEventListener('study-word-sync-changed', changed)
    kickWordSync()
    return () => window.removeEventListener('study-word-sync-changed', changed)
  }, [])
  useEffect(() => {
    const changed = () => setSketchSync(sketchSyncStatus())
    window.addEventListener('study-word-sketch-sync-changed', changed)
    kickSketchSync()
    return () => window.removeEventListener('study-word-sketch-sync-changed', changed)
  }, [])
  const refreshInsights = async () => {
    const request = ++insightsRequest.current
    try {
      const next = await getWordInsights()
      if (request === insightsRequest.current) { setInsights(next); setInsightsError('') }
    } catch (e) { if (request === insightsRequest.current) setInsightsError(e?.message || '读取失败') }
    finally { if (request === insightsRequest.current) setInsightsLoading(false) }
  }
  const dailyReady = !!daily
  useEffect(() => {
    if (dailyReady && view === 'home') refreshInsights()
  }, [dateKey, dailyReady, view, daily?.progress.completed])
  const run = async fn => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { await fn() } catch (e) { setError(e.message || '保存失败，请重试') }
    finally { lock.current = false; setBusy(false) }
  }
  const openGroup = n => run(async () => {
    const loaded = await startWordGroup(dateKey, n)
    const loadedSketches = await loadWordSketches(loaded.questions.map(item => item.word).filter(Boolean))
    const mode = normalizeWordStudyMode(loaded.practiceState?.wordStudyMode)
    setStudyMode(mode)
    const rounds = wordStudyRounds(loaded)
    const round = Math.min(loaded.matchedRoundCount || 0, rounds.length - 1)
    const ids = rounds[round].map(word => word.id)
    let next = appendGroupRetries(loaded, loaded.practiceState?.days[dateKey], ids, { mode, sketchMap: loadedSketches, fallbackWords: rounds[round] })
    next = applySketchQuestionTypes(next, { day: next.practiceState?.days[dateKey], wordIds: ids, mode, sketchMap: loadedSketches, fallbackWords: rounds[round] })
    if (next !== loaded) await cacheWordGroup(next)
    setSparkCelebration(null)
    setStudyRound(round)
    setSession({ ...next, sketchMap: loadedSketches }); setSketchMap(loadedSketches); setGroup(n); setFeedback(null)
    if (next.practiceState) {
      const answered = passedWordIds(next.practiceState.days[dateKey], daily.answered)
      setDaily({ ...daily, answered, progress: planProgress(daily.plan, answered) })
    }
    const pending = next.questions.findIndex(q => ids.includes(q.wordId) && isPendingDailyWordQuestion(q, next.practiceState?.days[dateKey]))
    const needsSketch = getWordsNeedingSketch(rounds[round], loadedSketches, mode)
    setIndex(Math.max(0, pending)); setView(needsSketch.length ? 'sketch' : pending < 0 ? 'matching' : 'quiz')
  })
  const studyRounds = wordStudyRounds(session)
  const roundWords = studyRounds[studyRound] || []
  const roundIds = roundWords.map(word => word.id)
  const q = session?.questions[index]
  const choose = async value => {
    if (feedback || !q || lock.current) return
    lock.current = true; setBusy(true)
    setFeedbackReady(false)
    try {
      const mode = daily.plan.newIds.includes(q.wordId) ? 'learn' : 'review'
      const answer = await answerTwoPassWord(session, q, value, dateKey, mode, roundIds)
      if (!hasWordSpark(session.practiceState?.days[dateKey]) && hasWordSpark(answer.session.practiceState.days[dateKey])) {
        setSparkCelebration(wordSparkStats(answer.session.practiceState, dateKey))
      }
      setSession(answer.session)
      setFeedback({ correct: answer.isCorrect, progress: answer.progress })
      if (answer.isCorrect) triggerCorrect()
      else triggerIncorrect()
      const answered = passedWordIds(answer.session.practiceState.days[dateKey], daily.answered)
      setDaily({ ...daily, answered, progress: planProgress(daily.plan, answered) })
      setError('')
    } catch (e) { setError(e.message || '本地保存失败，请重试') }
    finally { lock.current = false; setBusy(false) }
  }
  const advanceToNext = () => {
    cancelAutoAdvance()
    if (nextPendingIndex >= 0) {
      setIndex(nextPendingIndex); setFeedback(null); return
    }
    refreshInsights()
    setFeedback(null); setView('matching')
  }
  const next = () => {
    advanceToNext()
  }
  const finishMatching = () => run(async () => {
    const nextRound = studyRound + 1
    let next = { ...session, matchedRoundCount: nextRound }
    if (nextRound < studyRounds.length) {
      const ids = studyRounds[nextRound].map(word => word.id)
      const mode = normalizeWordStudyMode(next.practiceState?.wordStudyMode)
      next = appendGroupRetries(next, next.practiceState?.days[dateKey], ids, { mode, sketchMap, fallbackWords: studyRounds[nextRound] })
      next = applySketchQuestionTypes(next, { day: next.practiceState?.days[dateKey], wordIds: ids, mode, sketchMap, fallbackWords: studyRounds[nextRound] })
      const pending = next.questions.findIndex(item => ids.includes(item.wordId) && isPendingDailyWordQuestion(item, next.practiceState?.days[dateKey]))
      await cacheWordGroup(next)
      const needsSketch = getWordsNeedingSketch(studyRounds[nextRound], sketchMap, mode)
      setSession(next); setStudyRound(nextRound); setFeedback(null); setFeedbackReady(false)
      setIndex(Math.max(0, pending)); setView(needsSketch.length ? 'sketch' : pending < 0 ? 'matching' : 'quiz')
    } else {
      await cacheWordGroup(next)
      setSession(next); setView(sparkCelebration ? 'spark' : 'summary')
    }
  })
  const sketchWords = getWordsNeedingSketch(roundWords, sketchMap, normalizeWordStudyMode(session?.practiceState?.wordStudyMode))
  const completeSketch = async sketch => {
    const word = sketchWords[0]
    if (!word) return
    await saveWordSketchLocal(word.id, word.spelling, sketch)
    const nextMap = { ...sketchMap, [word.id]: sketch }
    setSketchMap(nextMap)
    const mode = normalizeWordStudyMode(session?.practiceState?.wordStudyMode)
    const updated = applySketchQuestionTypes(session, { day: session.practiceState?.days?.[dateKey], wordIds: roundIds, mode, sketchMap: nextMap, fallbackWords: roundWords })
    setSession({ ...updated, sketchMap: nextMap })
    if (getWordsNeedingSketch(roundWords, nextMap, mode).length) return
    const pending = updated.questions.findIndex(item => roundIds.includes(item.wordId) && isPendingDailyWordQuestion(item, updated.practiceState?.days[dateKey]))
    setIndex(Math.max(0, pending)); setView(pending < 0 ? 'matching' : 'quiz')
  }
  const cancelAutoAdvance = useCorrectAutoAdvance({
    enabled: view === 'quiz' && feedback?.correct === true && feedbackReady && !busy && !error,
    questionKey: `${dateKey}:${session?.id}:${q?.id}`,
    onAdvance: next
  })
  if (view === 'course') return <CourseWords dateKey={dateKey} onClose={() => setView('home')} />
  const totalWords = new Set((session?.questions || []).map(item => item.wordId)).size
  const wrongWords = [...new Map((session?.questions || []).filter(item => item.isCorrect === false).map(item => [item.wordId, item.word])).values()]
  const groupCount = Math.ceil((daily?.progress.total || 0) / WORD_GROUP_SIZE)
  const plannedWordIds = daily?.plan?.ids || []
  const answeredWordIds = daily?.answered || []
  const nextGroup = Array.from({ length: groupCount }, (_, n) => n).find(n => plannedWordIds.slice(n * WORD_GROUP_SIZE, (n + 1) * WORD_GROUP_SIZE).some(id => !answeredWordIds.includes(id)))
  const completedGroups = Array.from({ length: groupCount }, (_, n) => plannedWordIds.slice(n * WORD_GROUP_SIZE, (n + 1) * WORD_GROUP_SIZE)).filter(ids => ids.every(id => answeredWordIds.includes(id))).length
  if (view === 'spark' && sparkCelebration) return <SparkCelebration stats={sparkCelebration} date={dateKey} busy={busy} error={error} hasNext={nextGroup != null} onHome={onClose} onContinue={() => {
    if (nextGroup != null) openGroup(nextGroup)
    else onClose()
  }}/>
  const canStudy = dateKey === toStudyKey()
  const nextPendingIndex = session?.questions.findIndex(item => roundIds.includes(item.wordId)
    && isPendingDailyWordQuestion(item, session.practiceState?.days[dateKey])) ?? -1
  return <div className="studio-page word-learning-page">
    <header className="studio-header"><button onClick={view === 'home' ? onClose : () => { setView('home'); setFeedback(null); refreshInsights() }} disabled={busy}>‹ {view === 'home' ? '今日任务' : '单词中心'}</button><span>单词学习 · {getPlanConfig(studyMode).shortLabel}</span><div className="answer-feedback-controls"><span className="muted">{sketchSync.pending ? `画作待同步 ${sketchSync.pending}` : '画作已同步'}</span><AnswerFeedbackToggle /></div></header>
    <main className="studio-main">
      <div className="word-sync-status" role="status">{sync.pending ? sync.error ? `已保存在本机 · ${sync.pending} 次作答待同步，联网后自动重试` : `本地已保存 · 后台同步中（${sync.pending}）` : '学习记录已同步'}{sync.pending > 0 && <button onClick={kickWordSync}>重试同步</button>}</div>
      {error && <div role="alert" className="notice error">{error}<button disabled={busy} onClick={() => run(() => refresh(true))}>重新读取进度</button></div>}
      {view === 'home' && <>
        <div className="page-intro"><div><span className="eyebrow">每天认词，循序记牢</span><h1>看英文，记住中文意思。</h1><p>先背 5 个词并配对，再背 6 个词并配对；未过关的词在本轮继续巩固。</p></div><span className="intro-symbol">Aa</span></div>
        <section className="learning-overview"><div><span>今日单词计划{daily?.plan?.light ? ' · 轻量日' : ''}</span><h2>{daily?.progress.completed || 0}<small> / {daily?.progress.total || 0} 个</small></h2><p>{daily ? `${daily.newCount} 个新词 · ${(daily.progress.total || 0) - daily.newCount} 个复习词` : '正在安排今天的单词…'}</p></div><div className="overview-detail"><b>{daily?.progress.complete ? '今日单词打卡完成 ✓' : '首次学到 95%；隔日首答正确即过关'}</b><span>{groupCount ? `每 11 个词休息一下 · 共 ${groupCount} 组` : '按自己的节奏开始'}</span><span>每组先背 5 个并配对，再背 6 个并配对</span></div><button className="primary-action word-plan-start" disabled={busy || !canStudy || nextGroup == null} onClick={() => openGroup(nextGroup)}>{!daily ? '正在安排…' : !canStudy ? '仅可查看历史记录' : nextGroup == null ? daily.progress.total ? '今日已完成 ✓' : '暂无待学单词' : daily.progress.completed ? '继续背诵 →' : '开始背诵 →'}</button></section>
        <WordLearningOverview data={insights} loading={insightsLoading} error={insightsError} onCourse={() => setView('course')} />
        <details className="learning-details"><summary>复习安排与轻量日</summary><p>{daily?.plan?.settingsKey ? '后台两项组数合计为每日总量，每组 11 个词；优先安排到期复习，新词补足差额，复习达到总量时不安排新词，词库不足时按实际数量学习。到期复习优先巩固记忆较弱的词。' : '优先巩固记忆较弱的到期复习词，新词和复习互相补足至 55 个，合计不足时按实际数量学习。'}首次学习日通过看英文选中文巩固，掌握估计达到 95% 才过关。从第二个学习日起，当天第一次作答正确就直接过关，跳过这个词剩余的题；首答错误则继续原来的 95% 流程。未过关词在本轮末尾重练；今天答错过的词明天仍会复习。积压复习还有 {daily?.backlog || 0} 个。</p><button disabled={busy || !daily?.progress.total || !!daily?.plan?.groups?.some(Boolean) || daily?.plan?.light} onClick={() => run(async () => { await setLightWordDay(dateKey); await refresh() })}>今天只做一组</button></details>
        {daily && !daily.progress.total && <div className="empty-note">今天没有待学词。可以进入课内默写，或在管理台导入词表。</div>}
      </>}
      {view === 'quiz' && q && <>
        <div className="word-group-progress" role="progressbar" aria-label="今日单词学习进度" aria-valuemin={0} aria-valuemax={daily.progress.total} aria-valuenow={daily.progress.completed} aria-valuetext={`已完成 ${completedGroups}/${groupCount} 组，${daily.progress.completed}/${daily.progress.total} 个单词`}>
          {Array.from({ length: groupCount }, (_, n) => {
            const ids = daily.plan.ids.slice(n * WORD_GROUP_SIZE, (n + 1) * WORD_GROUP_SIZE)
            const completed = ids.filter(id => daily.answered.includes(id)).length
                        // 前两个已完成单词各多推进一半，其余单词平均推进。
            const earlyProgress = Math.min(completed, 2) * 0.5
            const displayProgress = Math.min(1, (completed + earlyProgress) / (ids.length + 1))
            return <div className="word-group-progress-segment" key={n} aria-hidden="true"><div className="word-group-progress-fill" style={{ width: `${displayProgress * 100}%` }} /></div>
          })}
        </div>
        <WordPracticeSurface as="section" className="recognition-quiz answer-feedback-anchor">
          <WordMultiModeChoice key={`${dateKey}:${session.id}:${index}:${q.id}`} question={q} sketchMap={sketchMap} words={roundWords} feedback={feedback} busy={busy} onChoose={choose} onNext={next} onFeedbackReady={setFeedbackReady} />
        </WordPracticeSurface>
      </>}
      {view === 'sketch' && sketchWords[0] && <WordSketchPad key={sketchWords[0].id} word={sketchWords[0]} progressText={`${roundWords.length - sketchWords.length + 1}/${roundWords.length}`} onComplete={completeSketch} />}
      {view === 'matching' && <WordMatchingGame key={`${session.id}:${studyRound}`} words={roundWords}
        round={studyRound} totalRounds={studyRounds.length} busy={busy}
        continueLabel={studyRounds[studyRound + 1] ? `继续背诵 ${studyRounds[studyRound + 1].length} 个词` : '继续'}
        onContinue={finishMatching} />}
      {view === 'summary' && <section className="session-summary word-group-summary"><div className="group-confetti" aria-hidden="true">{['🌸','✿','🌼','✦','🌺','✿','🌸','✦','🌼','✿','🌺','✦'].map((petal, n) => <span key={n} style={{ left: `${n * 8}%`, animationDelay: `${n * 80}ms` }}>{petal}</span>)}</div><span className="summary-seal">🌸</span><h1>已完成 {completedGroups}/{groupCount} 组</h1><p>这 {totalWords} 个词背完啦！{wrongWords.length ? `${wrongWords.length} 个错词已在本组重新过关，明天再巩固。` : '继续保持！'}</p>{!!wrongWords.length && <div className="word-summary-list">{wrongWords.map(word => <p key={word.id}><strong>{word.spelling}</strong><span>{word.chinese}</span></p>)}</div>}<div className="summary-actions"><button className="primary-action" disabled={busy} onClick={() => nextGroup != null ? openGroup(nextGroup) : onClose()}>{nextGroup != null ? '继续 →' : '完成，返回今日任务'}</button></div></section>}
    </main>
  </div>
}
