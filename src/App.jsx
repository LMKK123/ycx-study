import { useCallback, useEffect, useRef, useState } from 'react'
import DateSelector from './components/DateSelector'
import TaskItem from './components/TaskItem'
import Admin from './components/Admin'
import MemoryOverview from './components/MemoryOverview'
import FlowerCelebration from './components/FlowerCelebration'
import WordTodayCard from './components/WordTodayCard'
import WordCenter from './components/WordCenter'
import Login from './components/Login'
import PartyMascot from './components/PartyMascot'
import { getCurrentUser, logout } from './lib/auth'
import { getTasks } from './store/tasks'
import { getFlower } from './store/flowers'
import { getWordDashboard } from './store/words'
import {
  toKey,
  fromKey,
  prettyDate,
  weekdayLabel,
  isSameDay,
  addDays,
  getStudyDate,
  msUntilNextStudyDay
} from './utils/date'

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => getCurrentUser())
  const [today, setToday] = useState(() => getStudyDate())
  const [selectedDate, setSelectedDate] = useState(() => getStudyDate())
  const [showAdmin, setShowAdmin] = useState(false)
  const [page, setPage] = useState('home')
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(false)
  const [wordStats, setWordStats] = useState(null)
  const [wordLoading, setWordLoading] = useState(false)
  const [wordStartMode, setWordStartMode] = useState(null)
  const [hasFlower, setHasFlower] = useState(false)
  const [celebration, setCelebration] = useState(null)
  // Which date already played its celebration, so re-loads of the same day
  // (e.g. after uploading a photo) don't replay it.
  const celebratedKeyRef = useRef(null)
  const yesterdayCheckedRef = useRef(false)
  const loadedDateRef = useRef(null)

  const dateKey = toKey(selectedDate)

  // Keep an open page aligned with the 04:00 study-day boundary. If the
  // parent was viewing "today", move it forward automatically; leave a
  // deliberately selected historical date alone.
  useEffect(() => {
    let timer
    const scheduleRollover = () => {
      timer = setTimeout(() => {
        const nextToday = getStudyDate()
        if (isSameDay(nextToday, today)) {
          scheduleRollover()
          return
        }
        yesterdayCheckedRef.current = false
        setSelectedDate((selected) => isSameDay(selected, today) ? nextToday : selected)
        setToday(nextToday)
      }, msUntilNextStudyDay() + 250)
    }
    scheduleRollover()
    return () => clearTimeout(timer)
  }, [today])

  const load = useCallback(async () => {
    // Keep the current page stable during same-day saves. A blocking loading
    // state is only useful for the first visit or when switching dates.
    const showLoading = loadedDateRef.current !== dateKey
    if (showLoading) {
      setLoading(true)
      setWordLoading(true)
    }
    try {
      const [list, flower, words] = await Promise.all([
        getTasks(dateKey),
        getFlower(dateKey).catch(() => false),
        getWordDashboard(dateKey).catch((error) => {
          console.info('单词模块暂不可用：', error?.message || error)
          return null
        })
      ])
      setTasks(list)
      setHasFlower(flower)
      setWordStats(words)
      if (flower && celebratedKeyRef.current !== dateKey) {
        celebratedKeyRef.current = dateKey
        const isTodayKey = dateKey === toKey(today)
        setCelebration({
          title: '获得小红花啦！',
          subtitle: isTodayKey
            ? '今天的表现得到了表扬，太棒啦，继续加油鸭～'
            : `${prettyDate(fromKey(dateKey))} 的表现得到了表扬，太厉害啦～`
        })
      } else if (!flower && celebratedKeyRef.current !== dateKey) {
        // Landing on a non-flower day re-arms the celebration for the next visit.
        celebratedKeyRef.current = null
      }
    } catch (err) {
      console.error(err)
      alert('加载失败，请检查网络或 Supabase 配置：' + (err?.message || err))
    } finally {
      loadedDateRef.current = dateKey
      if (showLoading) {
        setLoading(false)
        setWordLoading(false)
      }
    }
  }, [dateKey, today])

  useEffect(() => {
    if (currentUser) load()
  }, [currentUser, load])

  // On first entry: if yesterday earned a flower, celebrate it too
  // (the current day's own celebration takes priority if both exist).
  useEffect(() => {
    if (!currentUser || yesterdayCheckedRef.current) return
    yesterdayCheckedRef.current = true
    const yesterday = addDays(today, -1)
    getFlower(toKey(yesterday))
      .then((has) => {
        if (!has) return
        setCelebration((cur) => cur || {
          title: '昨天收到小红花！',
          subtitle: `${prettyDate(yesterday)} 的表现超棒，被奖励了一朵小红花，今天也要加油哦～`
        })
      })
      .catch(() => {})
  }, [currentUser, today])

  if (!currentUser) {
    return <Login onSuccess={setCurrentUser} />
  }

  if (page === 'overview') {
    return <MemoryOverview onClose={() => setPage('home')} />
  }

  if (page === 'words') {
    return (
      <WordCenter
        dateKey={dateKey}
        initialMode={wordStartMode}
        onClose={() => { setWordStartMode(null); setPage('home'); load() }}
      />
    )
  }

  const normalTasks = tasks.filter((t) => !t.isReview)
  const reviewTasks = tasks.filter((t) => t.isReview)

  const doneCount = tasks.filter((t) => t.completed).length
  const total = tasks.length
  const percent = total ? Math.round((doneCount / total) * 100) : 0
  const isToday = isSameDay(selectedDate, today)

  const shiftWeek = (dir) => setSelectedDate((d) => addDays(d, dir * 7))

  return (
    <div className="app">
      <span className="sky-confetti confetti-one" aria-hidden="true" />
      <span className="sky-confetti confetti-two" aria-hidden="true" />
      <span className="sky-confetti confetti-three" aria-hidden="true" />

      <header className="app-header party-hero">
        <div className="header-top">
          <div className="party-brand">
            <span className="party-brand-mark">★</span>
            <div>
              <span>EGGY STUDY CLUB</span>
              <h1>蛋仔学习派对</h1>
            </div>
          </div>
          <div className="header-btns">
            <span className="current-user" title="当前账号"><i>👤</i><b>{currentUser}</b></span>
            {hasFlower && (
              <span className="flower-mark" title="这一天获得了小红花！" aria-label="小红花">
                🌺
              </span>
            )}
            <button className="admin-entry" title="记忆中心" aria-label="打开记忆中心" onClick={() => setPage('overview')}>🧠</button>
            <button className="admin-entry" title="家长后台" aria-label="打开家长后台" onClick={() => setShowAdmin(true)}>⚙️</button>
            <button
              className="admin-entry"
              aria-label="退出登录"
              title="退出登录"
              onClick={() => {
                logout()
                yesterdayCheckedRef.current = false
                loadedDateRef.current = null
                celebratedKeyRef.current = null
                setTasks([])
                setWordStats(null)
                setHasFlower(false)
                setCurrentUser(null)
              }}
            >
              ⏻
            </button>
          </div>
        </div>
        <div className="party-hero-main">
          <div className="party-hero-copy">
            <span className="party-kicker">TODAY'S ADVENTURE · 今日冒险</span>
            <h2>{isToday ? `嗨，${currentUser}！准备闯关了吗？` : '正在回看这一天的冒险'}</h2>
            <p>{isToday ? '把今天的任务变成星星，一关一关点亮学习岛。' : `${prettyDate(selectedDate)} 的任务和成长记录都在这里。`}</p>
            <div className="party-hero-stats">
              <span><b>{percent}%</b><small>关卡进度</small></span>
              <span><b>{doneCount}</b><small>已集星星</small></span>
              <span><b>{hasFlower ? '1' : '0'}</b><small>今日红花</small></span>
            </div>
          </div>
          <div className="party-hero-visual">
            <span className="hero-orbit orbit-one">★</span>
            <span className="hero-orbit orbit-two">✦</span>
            <PartyMascot />
            <span className="hero-platform" />
          </div>
        </div>
      </header>

      <section className="party-board">
        <div className="party-board-title"><span />本周闯关地图<span /></div>
        <DateSelector
          selectedDate={selectedDate}
          today={today}
          onSelect={setSelectedDate}
          onShiftWeek={shiftWeek}
        />

        <div className="day-heading">
          <div className="day-heading-left">
            <span className="day-heading-date">{prettyDate(selectedDate)}</span>
            <span className="day-heading-week">{weekdayLabel(selectedDate)}</span>
            {isToday && <span className="today-badge">今日主线</span>}
          </div>
          {total > 0 && <span className="day-heading-count">★ {doneCount}/{total}</span>}
        </div>

        {wordStats && (
          <WordTodayCard
            stats={wordStats}
            loading={wordLoading}
            onOpen={() => { setWordStartMode(null); setPage('words') }}
            onStart={(mode) => { setWordStartMode(mode); setPage('words') }}
          />
        )}

        {hasFlower && (
          <button type="button" className="flower-banner" onClick={() => setCelebration({
            title: '获得小红花啦！',
            subtitle: isToday
              ? '今天的表现得到了表扬，太棒啦，继续加油鸭～'
              : `${prettyDate(selectedDate)} 的表现得到了表扬，太厉害啦～`
          })}>
            <span className="fb-flower">🌺</span>
            <div className="fb-text">
              <strong>发现隐藏奖励：小红花！</strong>
              <span>表现得到了表扬，点一下再庆祝一次 🎉</span>
            </div>
            <span className="fb-spark">✨</span>
          </button>
        )}

        {total > 0 && (
          <div className="progress-wrap">
            <div className="progress-label">
              <span>今日星星能量</span>
              <strong>{percent === 100 ? '满格！' : `${percent}%`}</strong>
            </div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${percent}%` }}><i>★</i></div>
            </div>
            <span className="progress-text">
              {percent === 100 ? '全部完成，终点宝箱已开启！🎉' : '再完成一点，星星能量就会继续长大～'}
            </span>
          </div>
        )}

        <main className="task-list">
          {loading ? (
            <div className="empty-state"><div className="empty-emoji">⏳</div><p>关卡加载中…</p></div>
          ) : total === 0 ? (
            <div className="empty-state">
              <div className="empty-emoji">🐣</div>
              <p>这一天是自由探索日</p>
              <span>还没有任务，可以去后台布置新关卡～</span>
            </div>
          ) : (
            <>
              {normalTasks.length > 0 && (
                <>
                  <div className="section-title"><span>01</span><div><small>MAIN QUEST</small>今日主线任务</div><i>📚</i></div>
                  {normalTasks.map((task) => (
                    <TaskItem key={task.id} task={task} onChange={load} />
                  ))}
                </>
              )}
              {reviewTasks.length > 0 && (
                <>
                  <div className="section-title review"><span>02</span><div><small>MEMORY QUEST</small>记忆复习区</div><i>🔁</i></div>
                  {reviewTasks.map((task) => (
                    <TaskItem key={task.id} task={task} onChange={load} />
                  ))}
                </>
              )}
            </>
          )}
        </main>
      </section>

      <footer className="party-footer"><span>★</span> 每天闯一关，成长看得见 <span>★</span></footer>

      {showAdmin && (
        <Admin
          today={today}
          username={currentUser}
          onClose={() => setShowAdmin(false)}
          onChanged={load}
        />
      )}

      {celebration && (
        <FlowerCelebration
          title={celebration.title}
          subtitle={celebration.subtitle}
          onClose={() => setCelebration(null)}
        />
      )}
    </div>
  )
}
