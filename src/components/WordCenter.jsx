import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  answerWordQuestion,
  completeWordSession,
  getOrCreateWordSession,
  getWordDashboard
} from '../store/words'
import WordSpeaker from './WordSpeaker'

const CORRECT_FEEDBACK_MS = 500
const WRONG_FEEDBACK_MS = 2000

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

export default function WordCenter({ dateKey, initialMode = null, onClose }) {
  const [view, setView] = useState('home')
  const [dashboard, setDashboard] = useState(null)
  const [session, setSession] = useState(null)
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState(null)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryIndex, setRetryIndex] = useState(0)
  const [startedInitial, setStartedInitial] = useState(false)
  const advanceTimerRef = useRef(null)
  const pendingAnswerSavesRef = useRef(new Set())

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
    setLoading(true)
    refreshDashboard()
      .then(() => {
        if (!alive || !initialMode || startedInitial) return
        setStartedInitial(true)
        startSession(initialMode)
      })
      .catch((err) => { if (alive) setError(err?.message || String(err)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [initialMode, refreshDashboard, startSession, startedInitial])

  const question = session?.questions[index]
  const answered = session?.questions.filter((item) => item.selectedIndex != null) || []
  const wrongQuestions = useMemo(
    () => (session?.questions || []).filter((item) => item.selectedIndex != null && !item.isCorrect),
    [session]
  )

  const choose = async (optionIndex) => {
    if (!question || busy || selected != null) return
    const isCorrect = optionIndex === question.correctIndex
    const answeredAt = new Date().toISOString()

    setSelected(optionIndex)
    setResult(isCorrect)
    setSession((current) => ({
      ...current,
      questions: current.questions.map((item, itemIndex) => itemIndex === index
        ? { ...item, selectedIndex: optionIndex, isCorrect, answeredAt }
        : item)
    }))

    const savePromise = answerWordQuestion(question, session.mode, optionIndex, dateKey)
      .catch((err) => {
        setError(`答题结果保存失败：${err?.message || String(err)}`)
      })
      .finally(() => pendingAnswerSavesRef.current.delete(savePromise))
    pendingAnswerSavesRef.current.add(savePromise)

    clearAdvanceTimer()
    advanceTimerRef.current = window.setTimeout(() => {
      advanceTimerRef.current = null
      nextQuestion()
    }, isCorrect ? CORRECT_FEEDBACK_MS : WRONG_FEEDBACK_MS)
  }

  const nextQuestion = async () => {
    if (index < session.questions.length - 1) {
      setIndex(index + 1)
      setSelected(null)
      setResult(null)
      return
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
    setView('home')
    setLoading(false)
  }

  if (loading && !dashboard) {
    return <div className="word-page"><div className="word-full-loading">🌱 正在准备单词花园…</div></div>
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
          <div className="youdao-credit">🔊 发音由有道智云语音合成提供</div>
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
    const correctText = question.correctIndex === 4
      ? `以上都没有，正确释义是“${question.word.chinese}”`
      : question.word.chinese
    return (
      <div className="word-page word-quiz-page">
        <header className="word-page-header">
          <button className="page-back" onClick={returnHome}>‹ 返回</button>
          <span>{session.mode === 'learn' ? '📝 学习测试' : '🔁 今日复习'}</span>
          <span className="word-step">{index + 1}/{session.questions.length}</span>
        </header>
        <div className="word-card-progress"><i style={{ width: `${(index + 1) / session.questions.length * 100}%` }} /></div>
        <main className="quiz-card">
          <span className="quiz-prompt">请选择正确的中文意思</span>
          <WordIdentity word={question.word} showMeaning={false} />
          <div className="youdao-credit quiz-credit">发音由有道智云语音合成提供</div>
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
          {selected != null && (
            <div className={`quiz-feedback ${result ? 'right' : 'miss'}`}>
              <strong>{result ? '答对啦！✨' : '再记一下这个词'}</strong>
              {!result && <span>正确答案：{correctText}</span>}
            </div>
          )}
        </main>
        {error && <div className="word-error">{error}</div>}
        <button className="quiz-next" disabled>
          {selected == null
            ? (index < session.questions.length - 1 ? '选择答案后进入下一题' : '选择答案后查看结果')
            : result
              ? (index < session.questions.length - 1 ? '答对啦，0.5 秒后进入下一题…' : '答对啦，0.5 秒后查看结果…')
              : (index < session.questions.length - 1 ? '再记一下，2 秒后进入下一题…' : '再记一下，2 秒后查看结果…')}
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
    const correctCount = session.questions.filter((item) => item.isCorrect).length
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
          <div className="summary-score"><strong>{correctCount}</strong><span>/ {session.questions.length} 首次答对</span></div>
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
            <div><span>复习模块</span><strong>{dashboard?.reviewCount || 0} 个到期</strong><small>{dashboard?.reviewCount ? '按记忆状态安排，逾期优先' : '今天没有到期单词'}</small></div>
            <i>›</i>
          </button>
        </div>
      )}
    </div>
  )
}
