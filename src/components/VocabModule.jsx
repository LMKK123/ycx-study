import { useCallback, useEffect, useMemo, useState } from 'react'
import VocabCard from './VocabCard'
import { getWords, getExamStats, recordExam } from '../store/words'
import { parseCard, colorForGroup } from '../utils/wordParse'
import { prettyDate, fromKey } from '../utils/date'
import {
  getWordMemoryDay,
  getWordStartDate,
  wasExaminedOn
} from '../utils/wordSchedule'

function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function ColoredSentence({ segments, chinese = false }) {
  return (
    <div className={`wb-sentence ${chinese ? 'cn' : ''}`}>
      {segments.map((segment, index) => {
        const color = colorForGroup(segment.group)
        return (
          <span
            key={index}
            className={color ? 'sentence-segment' : undefined}
            style={color ? { color, '--segment-color': color } : undefined}
          >
            {segment.text}
          </span>
        )
      })}
    </div>
  )
}

export default function VocabModule({ onClose }) {
  const [view, setView] = useState('home') // home | practice | exam | book | wrong | rank
  const [words, setWords] = useState([])
  const [stats, setStats] = useState({})
  const [loading, setLoading] = useState(true)

  const [session, setSession] = useState([])
  const [index, setIndex] = useState(0)
  const [sessionBack, setSessionBack] = useState('home')
  const [sessionTitle, setSessionTitle] = useState('练习模式')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [w, s] = await Promise.all([getWords(), getExamStats()])
      setWords(w)
      setStats(s)
    } catch (e) {
      alert('读取失败：' + (e?.message || e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const todayWords = useMemo(
    () => words
      .map((word) => ({ ...word, memoryDay: getWordMemoryDay(word) }))
      .filter((word) => word.memoryDay),
    [words]
  )
  const examDone = todayWords.filter((w) => wasExaminedOn(stats[w.id])).length
  const examPassed = todayWords.filter(
    (w) => wasExaminedOn(stats[w.id]) && stats[w.id]?.passed
  ).length
  const examRemaining = Math.max(0, todayWords.length - examDone)
  const wrongWords = useMemo(
    () => words.filter((word) => stats[word.id]?.attempted && !stats[word.id]?.passed),
    [words, stats]
  )

  const startPractice = (source = words, options = {}) => {
    if (source.length === 0) return alert('这里还没有可以练习的单词')
    setSession(shuffle(source))
    setIndex(0)
    setSessionBack(options.back || 'home')
    setSessionTitle(options.title || '练习模式')
    setView('practice')
  }

  const startExam = () => {
    const remaining = todayWords.filter((w) => !wasExaminedOn(stats[w.id]))
    if (words.length === 0) return alert('还没有单词，请先在后台导入')
    if (todayWords.length === 0) return alert('今天没有根据记忆曲线到期的单词')
    if (remaining.length === 0) return alert('今天到期的单词已经全部考完啦！')
    setSession(shuffle(remaining))
    setIndex(0)
    setSessionBack('home')
    setSessionTitle('考试模式')
    setView('exam')
  }

  const handleFinish = async (result) => {
    if (result.wordId) {
      // exam recording
      try {
        await recordExam(result.wordId, {
          passed: result.passed,
          errorDelta: result.errorDelta
        })
      } catch (e) {
        alert('保存成绩失败：' + (e?.message || e))
        throw e
      }
      setStats((prev) => ({
        ...prev,
        [result.wordId]: {
          attempted: true,
          passed: result.passed,
          errorCount: (prev[result.wordId]?.errorCount || 0) + result.errorDelta,
          updatedAt: new Date().toISOString()
        }
      }))
      return
    }
    if (result.next) {
      const nextIndex = index + 1
      if (nextIndex >= session.length) {
        setView(sessionBack)
        alert('本轮完成，太棒啦！🎉')
      } else {
        setIndex(nextIndex)
      }
    }
  }

  // ---- Ranking data ----
  const ranking = useMemo(() => {
    return words
      .map((w) => ({
        id: w.id,
        word: w.word,
        passed: !!stats[w.id]?.passed,
        errorCount: stats[w.id]?.errorCount || 0
      }))
      .filter((r) => r.errorCount > 0)
      .sort((a, b) => b.errorCount - a.errorCount)
  }, [words, stats])

  const Header = ({ title, back }) => (
    <header className="page-header">
      <button className="page-back" onClick={back}>‹ 返回</button>
      <h1>{title}</h1>
      <span className="page-back placeholder" />
    </header>
  )

  if (loading) {
    return (
      <div className="page">
        <Header title="📖 背单词" back={onClose} />
        <div className="empty-state"><div className="empty-emoji">⏳</div><p>加载中…</p></div>
      </div>
    )
  }

  // ---- Session views ----
  if (view === 'practice' || view === 'exam') {
    const current = session[index]
    return (
      <div className="page">
        <Header
          title={view === 'exam' ? '📝 考试模式' : `✍️ ${sessionTitle}`}
          back={() => setView(sessionBack)}
        />
        <div className="vocab-progress">
          {view === 'exam' ? '本轮' : '练习'} {index + 1} / {session.length}
          <span className="vocab-progress-sub">
            {view === 'exam'
              ? `今日每词仅作答一次 · 记忆曲线第 ${current?.memoryDay || 1} 天`
              : '不计次数与完成进度'}
          </span>
        </div>
        {current && (
          <VocabCard key={current.id} word={current} mode={view} onFinish={handleFinish} />
        )}
      </div>
    )
  }

  // ---- Word book ----
  if (view === 'book') {
    return (
      <div className="page">
        <Header title={`📚 生词本（${words.length}）`} back={() => setView('home')} />
        {words.length === 0 ? (
          <div className="empty-state"><div className="empty-emoji">📭</div><p>还没有单词</p><span>去后台导入吧～</span></div>
        ) : (
          <div className="word-book-list">
            {words.map((w) => {
              const c = parseCard(w.en, w.cn)
              return (
                <div className="word-book-item" key={w.id}>
                  <div className="wb-head">
                    <div className="wb-word">{w.word}</div>
                    <span className="wb-status">
                      首背 {prettyDate(fromKey(getWordStartDate(w)))}
                    </span>
                  </div>
                  <ColoredSentence segments={c.enSegs} />
                  <ColoredSentence segments={c.cnSegs} chinese />
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  // ---- Wrong answer book ----
  if (view === 'wrong') {
    return (
      <div className="page">
        <Header title={`📕 错题本（${wrongWords.length}）`} back={() => setView('home')} />
        {wrongWords.length === 0 ? (
          <div className="empty-state">
            <div className="empty-emoji">🌟</div>
            <p>错题本还是空的</p>
            <span>考试中没有双向答对的单词会自动收进来</span>
          </div>
        ) : (
          <>
            <div className="wrong-book-intro">
              <div>
                <strong>集中复习 {wrongWords.length} 个错词</strong>
                <span>专项练习不会改变考试成绩或完成进度</span>
              </div>
              <button
                className="mini-btn wrong-practice-btn"
                onClick={() => startPractice(wrongWords, { back: 'wrong', title: '错题专项练习' })}
              >
                开始练习
              </button>
            </div>
            <div className="word-book-list">
              {wrongWords.map((word) => {
                const card = parseCard(word.en, word.cn)
                return (
                  <div className="word-book-item wrong-item" key={word.id}>
                    <div className="wb-head">
                      <div className="wb-word">{word.word}</div>
                      <span className="wrong-count">
                        错 {stats[word.id]?.errorCount || 0} 次
                      </span>
                    </div>
                    <ColoredSentence segments={card.enSegs} />
                    <ColoredSentence segments={card.cnSegs} chinese />
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>
    )
  }

  // ---- Ranking ----
  if (view === 'rank') {
    return (
      <div className="page">
        <Header title="🏆 错误排行榜" back={() => setView('home')} />
        {ranking.length === 0 ? (
          <div className="empty-state"><div className="empty-emoji">✨</div><p>还没有错误记录</p><span>考试模式答错的单词会出现在这里</span></div>
        ) : (
          <>
            <div className="rank-list">
              {ranking.map((r, i) => (
                <div className={`rank-item ${i < 3 ? 'top' : ''}`} key={r.id}>
                  <span className="rank-no">{i + 1}</span>
                  <span className="rank-word">
                    {r.word}
                    <small>{r.passed ? '已过关' : '已收入错题本'}</small>
                  </span>
                  <span className="rank-count">错 {r.errorCount} 次</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    )
  }

  // ---- Home ----
  return (
    <div className="page">
      <Header title="📖 背单词" back={onClose} />

      <div className="vocab-home">
        <div className="vocab-hero">
          <span className="vocab-kicker">WORD STUDIO</span>
          <strong>
            {words.length
              ? (todayWords.length ? `今天有 ${todayWords.length} 个单词到期` : '今天没有到期单词')
              : '先导入你的第一组单词'}
          </strong>
          <span>按第 1、2、4、7、15 天复习；双向全对才算过关。</span>
          {words.length > 0 && (
            <div className="vocab-stat-line">
              <span><b>{examPassed}</b> 已过关</span>
              <span><b>{examRemaining}</b> 待考试</span>
              <span><b>{wrongWords.length}</b> 错题</span>
            </div>
          )}
        </div>

        <div className="vocab-mode-grid">
          <button className="vocab-tile practice" onClick={() => startPractice()}>
            <span className="vt-emoji">✍️</span>
            <span className="vt-title">练习模式</span>
            <span className="vt-sub">无限练习 · 按住看答案 · 不计进度</span>
            <span className="vt-action">开始练习 <b>→</b></span>
          </button>

          <button className="vocab-tile exam" onClick={startExam}>
            <span className="vt-emoji">📝</span>
            <span className="vt-title">考试模式</span>
            <span className="vt-sub">每日到期词 · 当天仅一次 · 双向全对才过关</span>
            <span className="vt-action">
              {examRemaining > 0
                ? `开始今日考试（剩 ${examRemaining}）`
                : (todayWords.length ? '今日考试已完成' : '今天没有到期单词')} <b>→</b>
            </span>
          </button>
        </div>

        <div className="vocab-tool-title">我的单词工具</div>
        <div className="vocab-tools">
          <button className="vocab-tile small" onClick={() => setView('book')}>
            <span className="tool-icon book">Aa</span>
            <span className="tool-copy"><b>生词本</b><small>全部已添加单词</small></span>
            <span className="vt-badge">{words.length}</span>
          </button>
          <button className="vocab-tile small" onClick={() => setView('wrong')}>
            <span className="tool-icon wrong">!</span>
            <span className="tool-copy"><b>错题本</b><small>考试错词专项复习</small></span>
            <span className="vt-badge">{wrongWords.length}</span>
          </button>
          <button className="vocab-tile small" onClick={() => setView('rank')}>
            <span className="tool-icon rank">↗</span>
            <span className="tool-copy"><b>错误排行榜</b><small>按累计错误次数排序</small></span>
            <span className="vt-badge">{ranking.length}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
