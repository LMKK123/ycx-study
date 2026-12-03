import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  answerWordQuestion,
  completeWordSession,
  createRetryQuestion,
  getOrCreateWordSession,
  getWordDashboard,
  getWordSession,
  getWordTodayAttempts
} from '../store/words'
import WordSpeaker, { playWord } from './WordSpeaker'
import WordPracticeSurface from './WordPracticeSurface'
import WordRecallOptions from './WordRecallOptions'
import { sessionRetryNeeded } from '../lib/wordPractice'

const CORRECT_FEEDBACK_MS = 500
// 错词不放到队尾，而是穿插到后面第几道题再考；连续答对两次才算过关。
const RETRY_INSERT_GAP = 3

function WordIdentity({ word, showMeaning = true }) {
  return (
    <div className="word-identity">
      <div className="word-spelling-row">
        <span className="word-spelling">{word.spelling}</span>
        <WordSpeaker word={word} />
      </div>
      <div className="word-phonetic">{word.phonetic || '音标待补充'}</div>
      {showMeaning && (
        <div className="word-meaning">
          {word.partOfSpeech && <span>{word.partOfSpeech}</span>}
          <strong>{word.chinese}</strong>
        </div>
      )}
    </div>
  )
}

export default function WordCenter({ dateKey, initialMode = null, initialStats = null, onClose }) {
  const [view, setView] = useState('home')
  const [dashboard, setDashboard] = useState(initialStats)
  const [session, setSession] = useState(null)
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState(null)
  const [result, setResult] = useState(null)
  const [wrongDetail, setWrongDetail] = useState(null)
  const [todayAttempts, setTodayAttempts] = useState(null)
  const [loading, setLoading] = useState(!initialStats)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryIndex, setRetryIndex] = useState(0)
  const [startedInitial, setStartedInitial] = useState(false)
  const advanceTimerRef = useRef(null)
  const pendingAnswerSavesRef = useRef(new Set())
  // 多道重考题可能同时在写入，用本地计数错开 position，避免唯一约束冲突。
  const pendingRetriesRef = useRef(0)
  const pendingRetrySavesRef = useRef(new Set())

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current != null) {
      window.clearTimeout(advanceTimerRef.current)
      advanceTimerRef.current = null
    }
  }, [])

  useEffect(() => clearAdvanceTimer, [clearAdvanceTimer])

  const refreshDashboard = useCallback(async () => {
    const data = await getWordDashboard(dateKey)
    setDashboard(data)
    return data
  }, [dateKey])

  const startSession = useCallback(async (mode) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const next = await getOrCreateWordSession(mode, dateKey)
      if (!next) {
        await refreshDashboard()
        setView('home')
        setError(mode === 'learn' ? '今天的新词已经学完啦！' : '今天没有需要复习的单词。')
        return
      }
      setSession(next)
      const firstUnanswered = next.questions.findIndex((question) => question.selectedIndex == null)
      setIndex(firstUnanswered >= 0 ? firstUnanswered : 0)
      setSelected(null)
      setResult(null)
      setWrongDetail(null)
      setTodayAttempts(null)
      setView(mode === 'learn' && next.questions.every((question) => question.selectedIndex == null) ? 'cards' : 'quiz')
    } catch (err) {
      setError(err?.message || String(err))
      setView('home')
    } finally {
      setBusy(false)
      setLoading(false)
    }
  }, [busy, dateKey, refreshDashboard])

  useEffect(() => {
    let alive = true
    // 从主页直奔学习/复习时先开会话，仪表盘在后台静默加载，
    // 不再让用户等一次此刻用不到的统计查询。
    if (initialMode && !startedInitial) {
      setStartedInitial(true)
      startSession(initialMode)
    }
    refreshDashboard()
      .catch((err) => { if (alive) setError(err?.message || String(err)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [initialMode, refreshDashboard, startSession, startedInitial])

  const question = session?.questions[index]
  const answered = session?.questions.filter((item) => item.selectedIndex != null) || []
  // 一个词可能被重考多次，结果以它最后一次作答为准。
  const wordOutcomes = useMemo(() => {
    const lastByWord = new Map()
    for (const item of session?.questions || []) {
      if (item.selectedIndex != null) lastByWord.set(item.wordId, item)
    }
    const outcomes = [...lastByWord.values()]
    return {
      wrongQuestions: outcomes.filter((item) => !item.isCorrect),
      correctWords: outcomes.filter((item) => item.isCorrect).length,
      totalWords: new Set((session?.questions || []).map((item) => item.wordId)).size
    }
  }, [session])
  const wrongQuestions = wordOutcomes.wrongQuestions

  const choose = async (optionIndex) => {
    if (!question || busy || selected != null) return
    const isCorrect = optionIndex === question.correctIndex
    const answeredAt = new Date().toISOString()
    const updatedQuestions = session.questions.map((item, itemIndex) => itemIndex === index
      ? { ...item, selectedIndex: optionIndex, isCorrect, answeredAt }
      : item)

    setSelected(optionIndex)
    setResult(isCorrect)
    setSession((current) => ({ ...current, questions: updatedQuestions }))

    const savePromise = answerWordQuestion(question, session.mode, optionIndex, dateKey)
      .catch((err) => {
        setError(`答题结果保存失败：${err?.message || String(err)}`)
      })
      .finally(() => pendingAnswerSavesRef.current.delete(savePromise))
    pendingAnswerSavesRef.current.add(savePromise)

    // 这个词还没过关（刚答错，或答对但连续答对还不到两次）就穿插一道重考题。
    if (sessionRetryNeeded(updatedQuestions, question.wordId)) scheduleRetry()

    clearAdvanceTimer()
    if (isCorrect) {
      advanceTimerRef.current = window.setTimeout(() => {
        advanceTimerRef.current = null
        nextQuestion()
      }, CORRECT_FEEDBACK_MS)
      return
    }

    // 答错后先进入专门的错词页看读音和释义。
    // 立刻播放发音，趁着点击手势还在，避免浏览器拦截自动播放。
    playWord(question.word).catch(() => {})
    setWrongDetail(question)
    setTodayAttempts(null)
    setView('wrong-word')
  }

  // 把重考题插到当前题往后几道题的位置（剩余不够就排在最后），数据库里仍追加在末尾。
  const scheduleRetry = () => {
    const position = session.questions.reduce(
      (maximum, item) => Math.max(maximum, item.position),
      -1
    ) + 1 + pendingRetriesRef.current
    pendingRetriesRef.current += 1
    const retryPromise = createRetryQuestion(session, question, dateKey, position)
      .then((retryQuestion) => {
        setSession((current) => {
          if (!current) return current
          const questions = [...current.questions]
          questions.splice(Math.min(index + RETRY_INSERT_GAP, questions.length), 0, retryQuestion)
          return { ...current, questions }
        })
      })
      .catch((err) => setError(`错词重考安排失败：${err?.message || String(err)}`))
      .finally(() => {
        pendingRetriesRef.current = Math.max(0, pendingRetriesRef.current - 1)
        pendingRetrySavesRef.current.delete(retryPromise)
      })
    pendingRetrySavesRef.current.add(retryPromise)
  }

  useEffect(() => {
    if (view !== 'wrong-word' || !wrongDetail) return
    let alive = true
    ;(async () => {
      try {
        // 等本题的作答记录落库，今日进度才包含刚刚这次。
        await Promise.all([...pendingAnswerSavesRef.current])
        const attempts = await getWordTodayAttempts(wrongDetail.wordId, dateKey)
        if (alive) setTodayAttempts(attempts)
      } catch {
        if (alive) setTodayAttempts(null)
      }
    })()
    return () => { alive = false }
  }, [view, wrongDetail, dateKey])

  // 进入每道新题时自动播放；失败由同一单词的 WordSpeaker 显示。
  const currentQuestion = session?.questions[index]
  useEffect(() => {
    if (view !== 'quiz' || !currentQuestion?.word || currentQuestion.selectedIndex != null) return
    playWord(currentQuestion.word).catch(() => {})
  }, [view, currentQuestion])

  useEffect(() => {
    if (view !== 'retry') return
    const retry = wrongQuestions[retryIndex]
    if (!retry?.word) return
    playWord(retry.word).catch(() => {})
  }, [view, wrongQuestions, retryIndex])

  const continueAfterWrong = () => {
    setWrongDetail(null)
    setTodayAttempts(null)
    setView('quiz')
    nextQuestion()
  }

  const nextQuestion = async () => {
    if (index < session.questions.length - 1) {
      setIndex(index + 1)
      setSelected(null)
      setResult(null)
      return
    }
    if (pendingRetrySavesRef.current.size) {
      // 还有重考题在写入：等它落库，若冒出来未答的题就继续考，不直接结束本组。
      await Promise.all([...pendingRetrySavesRef.current])
      try {
        const latest = await getWordSession(session.id)
        const pendingIndex = latest.questions.findIndex((item) => item.selectedIndex == null)
        if (pendingIndex >= 0) {
          setSession(latest)
          setIndex(pendingIndex)
          setSelected(null)
          setResult(null)
          return
        }
      } catch {
        // 查不到就用当前状态收尾，不阻塞结算。
      }
    }
    setView('summary')
    try {
      await Promise.all([...pendingAnswerSavesRef.current])
      await completeWordSession(session.id)
      await refreshDashboard()
    } catch (err) {
      setError(err?.message || String(err))
    }
  }

  const returnHome = async () => {
    clearAdvanceTimer()
    setLoading(true)
    try { await refreshDashboard() } catch (err) { setError(err?.message || String(err)) }
    setSession(null)
    setWrongDetail(null)
    setTodayAttempts(null)
    setView('home')
    setLoading(false)
  }

  if (loading && !dashboard) {
    return <div className="word-page"><div className="word-full-loading">🌱 正在准备单词花园…</div></div>
  }

  if (busy && !session && initialMode && view === 'home' && !error) {
    return <div className="word-page"><div className="word-full-loading">📖 正在准备今天的题目…</div></div>
  }

  if (view === 'cards' && session?.questions?.length) {
    return (
      <div className="word-page word-study-page word-list-study-page">
        <header className="word-page-header">
          <button className="page-back" onClick={returnHome}>‹ 返回</button>
          <span>📖 今日学习</span>
          <span className="word-step">{session.questions.length} 个</span>
        </header>
        <main className="learn-word-sheet">
          <div className="learn-sheet-banner">
            <div><span>DAILY WORDS</span><strong>先看单词，再进入测验</strong></div>
            <i>🌟</i>
          </div>
          <div className="learn-word-grid">
            {session.questions.map((item, itemIndex) => (
              <article className="learn-word-row" key={item.id}>
                <span className="learn-word-number">{String(itemIndex + 1).padStart(2, '0')}</span>
                <div className="learn-word-main">
                  <div className="learn-word-head">
                    <strong>{item.word.spelling}</strong>
                    <WordSpeaker word={item.word} compact />
                  </div>
                  <span className="learn-word-phonetic">{item.word.phonetic || '音标待补充'}</span>
                  <p>{item.word.partOfSpeech && <i>{item.word.partOfSpeech}</i>}{item.word.chinese}</p>
                </div>
              </article>
            ))}
          </div>
          <div className="youdao-credit">🔊 发音由网易有道词典提供</div>
        </main>
        <div className="learn-test-dock">
          <span>都看完了吗？测验只考中文意思</span>
          <button onClick={() => { setIndex(0); setSelected(null); setResult(null); setView('quiz') }}>
            进入测验 <i>›</i>
          </button>
        </div>
      </div>
    )
  }

  if (view === 'quiz' && question?.word) {
    return (
      <div className="word-page word-quiz-page">
        <header className="word-page-header">
          <button className="page-back" onClick={returnHome}>‹ 返回</button>
          <span>{session.mode === 'learn' ? '📝 学习测试' : '🔁 今日复习'}</span>
          <span className="word-step">{index + 1}/{session.questions.length}</span>
        </header>
        <div className="word-card-progress"><i style={{ width: `${(index + 1) / session.questions.length * 100}%` }} /></div>
        <WordPracticeSurface as="main" className="quiz-card">
          <span className="quiz-prompt">先回忆中文意思，再选择答案</span>
          <WordIdentity word={question.word} showMeaning={false} />
          <div className="youdao-credit quiz-credit">发音由网易有道词典提供</div>
          <WordRecallOptions word={question.word} key={`${dateKey}:${session.id}:${index}:${question.id}`} answered={selected != null} disabled={busy}>
            <div className="quiz-options">
              {question.options.map((option, optionIndex) => {
                let state = ''
                if (selected != null) {
                  if (optionIndex === question.correctIndex) state = 'correct'
                  else if (optionIndex === selected) state = 'wrong'
                }
                return (
                  <button
                    key={`${option}-${optionIndex}`}
                    className={`quiz-option ${state}`}
                    disabled={selected != null || busy}
                    onClick={() => choose(optionIndex)}
                  >
                    <span>{String.fromCharCode(65 + optionIndex)}</span>
                    <strong>{option}</strong>
                  </button>
                )
              })}
            </div>
          </WordRecallOptions>
          {selected != null && result && (
            <div className="quiz-feedback right">
              <strong>答对啦！✨</strong>
            </div>
          )}
        </WordPracticeSurface>
        {error && <div className="word-error">{error}</div>}
        <button className="quiz-next" disabled>
          {selected == null
            ? (index < session.questions.length - 1 ? '选择答案后进入下一题' : '选择答案后查看结果')
            : (index < session.questions.length - 1 ? '答对啦，0.5 秒后进入下一题…' : '答对啦，0.5 秒后查看结果…')}
        </button>
      </div>
    )
  }

  if (view === 'wrong-word' && wrongDetail?.word) {
    return (
      <div className="word-page word-study-page">
        <header className="word-page-header">
          <button className="page-back" onClick={returnHome}>‹ 返回</button>
          <span>❌ 答错了，记一下这个词</span>
          <span className="word-step">{index + 1}/{session.questions.length}</span>
        </header>
        <main className="learn-word-card retry-card wrong-word-card">
          <span className="learn-kicker">先听读音，再看释义</span>
          <WordIdentity word={wrongDetail.word} />
          <div className="wrong-word-progress">
            {todayAttempts
              ? <>今日进度：已考察 <b>{todayAttempts.answered}</b> 次 · 答对 <b>{todayAttempts.correct}</b> 次</>
              : '今日进度加载中…'}
          </div>
          <span className="wrong-word-tip">
            这个词稍后还会穿插着再考，连续答对两次才算过关 👀
          </span>
        </main>
        <button className="quiz-next" onClick={continueAfterWrong}>
          {index < session.questions.length - 1 ? '记住了，下一题 ›' : '记住了，查看结果 ›'}
        </button>
      </div>
    )
  }

  if (view === 'retry' && wrongQuestions[retryIndex]?.word) {
    const retry = wrongQuestions[retryIndex]
    return (
      <div className="word-page word-study-page">
        <header className="word-page-header">
          <button className="page-back" onClick={() => setView('summary')}>‹ 结果</button>
          <span>💪 错词巩固</span>
          <span className="word-step">{retryIndex + 1}/{wrongQuestions.length}</span>
        </header>
        <main className="learn-word-card retry-card">
          <span className="learn-kicker">再听一次，再记一次</span>
          <WordIdentity word={retry.word} />
        </main>
        <button
          className="quiz-next"
          onClick={() => {
            if (retryIndex < wrongQuestions.length - 1) setRetryIndex(retryIndex + 1)
            else setView('summary')
          }}
        >
          {retryIndex < wrongQuestions.length - 1 ? '下一个错词' : '巩固完成'}
        </button>
      </div>
    )
  }

  if (view === 'summary' && session) {
    return (
      <div className="word-page word-summary-page">
        <header className="word-page-header">
          <button className="page-back" onClick={returnHome}>‹ 返回</button>
          <span>本组完成</span>
          <span className="page-back placeholder" />
        </header>
        <main className="word-summary-card">
          <div className="summary-star">{wrongQuestions.length ? '🌟' : '🏆'}</div>
          <h1>{wrongQuestions.length ? '完成一组，继续加油！' : '全部答对，太棒啦！'}</h1>
          <div className="summary-score"><strong>{wordOutcomes.correctWords}</strong><span>/ {wordOutcomes.totalWords} 个单词最终答对</span></div>
          {wrongQuestions.length > 0 && (
            <div className="summary-wrongs">
              <span>本组需要再看：</span>
              <div>{wrongQuestions.map((item) => <b key={item.id}>{item.word.spelling}</b>)}</div>
            </div>
          )}
          <div className="summary-actions">
            {wrongQuestions.length > 0 && (
              <button onClick={() => { setRetryIndex(0); setView('retry') }}>💪 巩固错词</button>
            )}
            <button className="primary" onClick={returnHome}>回到单词中心</button>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="word-page word-home-page">
      <header className="word-page-header">
        <button className="page-back" onClick={onClose}>‹ 返回</button>
        <span>🌱 单词花园</span>
        <span className="page-back placeholder" />
      </header>

      <section className="word-hero">
        <span className="word-hero-day">DAILY WORDS</span>
        <h1>每天记一点，单词长成小树</h1>
        <p>先学习新词，再把到期的词复习一遍。</p>
        <div className="word-hero-stats">
          <div><strong>{dashboard?.learnedToday || 0}</strong><span>今日新学</span></div>
          <div><strong>{dashboard?.reviewedToday || 0}</strong><span>今日复习</span></div>
          <div><strong>{dashboard?.accuracy == null ? '—' : `${dashboard.accuracy}%`}</strong><span>首次正确</span></div>
        </div>
      </section>

      {error && <div className="word-error">{error}</div>}

      {!dashboard?.hasWords ? (
        <div className="word-center-empty"><span>🪴</span><strong>单词花园还是空的</strong><p>请家长进入后台，先新建单词本并导入单词。</p></div>
      ) : (
        <div className="word-mode-grid">
          <button className="word-mode-card learn" onClick={() => startSession('learn')} disabled={busy || !dashboard?.newCount}>
            <span className="mode-illustration">📖</span>
            <div><span>学习模块</span><strong>{dashboard?.newCount || 0} 个新词</strong><small>{dashboard?.newCount ? '看卡片、听发音、选中文' : '今天的新词已学完'}</small></div>
            <i>›</i>
          </button>
          <button className="word-mode-card review" onClick={() => startSession('review')} disabled={busy || !dashboard?.reviewCount}>
            <span className="mode-illustration">🔁</span>
            <div><span>复习模块</span><strong>{dashboard?.reviewCount || 0} 个到期</strong><small>{dashboard?.reviewCount ? '优先巩固记忆较弱的词' : '今天没有到期单词'}</small></div>
            <i>›</i>
          </button>
        </div>
      )}
    </div>
  )
}
