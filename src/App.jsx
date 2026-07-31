import { useCallback, useEffect, useState } from 'react'
import DateSelector from './components/DateSelector'
import TaskItem from './components/TaskItem'
import Admin from './components/Admin'
import MemoryOverview from './components/MemoryOverview'
import Login, { isLoggedIn, logout } from './components/Login'
import { getTasks } from './store/tasks'
import { getFlower } from './store/flowers'
import { toKey, prettyDate, weekdayLabel, isSameDay, addDays } from './utils/date'

export default function App() {
  const [authed, setAuthed] = useState(() => isLoggedIn())
  const [today] = useState(() => new Date())
  const [selectedDate, setSelectedDate] = useState(() => new Date())
  const [showAdmin, setShowAdmin] = useState(false)
  const [page, setPage] = useState('home')
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(false)
  const [hasFlower, setHasFlower] = useState(false)

  const dateKey = toKey(selectedDate)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [list, flower] = await Promise.all([
        getTasks(dateKey),
        getFlower(dateKey).catch(() => false)
      ])
      setTasks(list)
      setHasFlower(flower)
    } catch (err) {
      console.error(err)
      alert('加载失败，请检查网络或 Supabase 配置：' + (err?.message || err))
    } finally {
      setLoading(false)
    }
  }, [dateKey])

  useEffect(() => {
    if (authed) load()
  }, [authed, load])

  if (!authed) {
    return <Login onSuccess={() => setAuthed(true)} />
  }

  if (page === 'overview') {
    return <MemoryOverview onClose={() => setPage('home')} />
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
      <header className="app-header">
        <div className="header-top">
          <h1>⭐ 学习小助手</h1>
          <div className="header-btns">
            {hasFlower && (
              <span className="flower-mark" title="这一天获得了小红花！" aria-label="小红花">
                🌺
              </span>
            )}
            <button className="admin-entry" onClick={() => setPage('overview')}>🧠</button>
            <button className="admin-entry" onClick={() => setShowAdmin(true)}>⚙️</button>
            <button
              className="admin-entry"
              onClick={() => { logout(); setAuthed(false) }}
            >
              ⏻
            </button>
          </div>
        </div>
        <p className="header-sub">
          {isToday ? '今天也要加油鸭～' : '查看其他日期的任务'}
        </p>
      </header>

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
          {isToday && <span className="today-badge">今日</span>}
        </div>
        {total > 0 && <span className="day-heading-count">{doneCount}/{total}</span>}
      </div>

      {total > 0 && (
        <div className="progress-wrap">
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <span className="progress-text">
            {percent === 100 ? '全部完成，太棒啦！🎉' : `已完成 ${percent}%`}
          </span>
        </div>
      )}

      <main className="task-list">
        {loading ? (
          <div className="empty-state"><div className="empty-emoji">⏳</div><p>加载中…</p></div>
        ) : total === 0 ? (
          <div className="empty-state">
            <div className="empty-emoji">🐣</div>
            <p>这一天还没有任务</p>
            <span>去后台添加任务吧～</span>
          </div>
        ) : (
          <>
            {normalTasks.length > 0 && (
              <>
                <div className="section-title">📚 今日任务</div>
                {normalTasks.map((task) => (
                  <TaskItem key={task.id} task={task} onChange={load} />
                ))}
              </>
            )}
            {reviewTasks.length > 0 && (
              <>
                <div className="section-title review">🔁 复习区（记忆曲线）</div>
                {reviewTasks.map((task) => (
                  <TaskItem key={task.id} task={task} onChange={load} />
                ))}
              </>
            )}
          </>
        )}
      </main>

      {showAdmin && (
        <Admin
          today={today}
          onClose={() => setShowAdmin(false)}
          onChanged={load}
        />
      )}
    </div>
  )
}
