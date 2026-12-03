import { useEffect, useId, useState } from 'react'
import Modal from './Modal'
import { localWordGrowth, wordGrowth } from '../store/wordAnswerOutbox'
import { wordSparkStats } from '../lib/wordSpark'
import { addDays, fromKey, getWeekDates, toKey, toStudyKey } from '../utils/date'
import './WordSpark.css'

export function SparkIcon({ muted = false, className = '' }) {
  const id = useId()
  return <svg className={`spark-icon ${className}`} viewBox="0 0 80 100" fill="none" aria-hidden="true">
    <defs><linearGradient id={id} x1="40" y1="10" x2="40" y2="96" gradientUnits="userSpaceOnUse"><stop stopColor={muted ? '#c8cdd2' : '#ffca00'}/><stop offset=".45" stopColor={muted ? '#bec5cd' : '#ffac16'}/><stop offset="1" stopColor={muted ? '#a9b2bc' : '#ff6375'}/></linearGradient></defs>
    <path d="M23 3c15 6 13 25 26 15 5-3 8-7 11-10 10 14 17 39 17 58 0 21-14 32-37 32C17 98 3 83 3 60 3 39 21 22 23 3Z" fill={`url(#${id})`}/>
    <path d="M37 51c-7 9-16 24-10 33 4 7 16 8 22 2 13-12-1-28-12-35Z" fill={muted ? '#e8ebee' : '#ffc2bf'}/>
  </svg>
}

const labels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function SparkCelebration({ stats, date, onContinue, onHome, hasNext, busy, error }) {
  const checked = new Set(stats.dates)
  const week = getWeekDates(fromKey(date))
  return <main className="spark-celebration">
    <div className="spark-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, n) => <i key={n} style={{ '--n': n }}/>)}</div>
    <div className="spark-celebration-content">
      <SparkIcon className="spark-hero"/>
      <div className="spark-celebration-copy" role="status"><strong>{stats.current}</strong><h1>天连续学习！</h1><p>今日火花已续上！</p></div>
      <section className="spark-week-card" aria-label="本周打卡情况">
        <div className="spark-week">{week.map((day, n) => {
          const key = toKey(day), done = checked.has(key)
          return <div key={key} className={`${done ? 'is-checked' : ''} ${key === date ? 'is-today' : ''}`} aria-label={`${key}${done ? ' 已打卡' : ' 未打卡'}`}><span>{done && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>}</span><b>{labels[n]}</b></div>
        })}</div>
        <p>{stats.current < 7 ? '你成功了！向连续学习 7 天出发。' : '每一天的坚持，都让你更进一步。'}</p>
      </section>
    </div>
    <div className="spark-celebration-actions">{error && <p role="alert">{error}</p>}<button className="spark-continue" disabled={busy} onClick={onContinue}>{busy ? '正在准备下一组…' : hasNext ? '继续' : '完成，返回今日任务'}</button>{hasNext && <button className="spark-home" disabled={busy} onClick={onHome}>先休息，返回今日任务</button>}</div>
  </main>
}

function SparkCalendar({ stats, today, onClose, loading, error, onRetry }) {
  const [month, setMonth] = useState(() => { const d = fromKey(today); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const year = month.getFullYear(), index = month.getMonth()
  const first = (month.getDay() + 6) % 7
  const length = new Date(year, index + 1, 0).getDate()
  const checked = new Set(stats.dates)
  const canNext = toKey(new Date(year, index + 1, 1)) <= today
  return <Modal label="连续学习日历" className="spark-calendar-overlay" onClose={onClose}>
    <header className="spark-calendar-header"><span>连续学习</span><button onClick={onClose} aria-label="关闭连续学习日历">×</button></header>
    <div className="spark-calendar-intro"><h2>{stats.todayChecked ? '今日火花已续上！' : stats.current ? '让火花继续闪亮' : '从今天，点亮小火花'}</h2><p>{stats.todayChecked ? '今天已完成一组单词，明天也要继续哦！' : '今天背完一组单词，就能续上火花。'}</p></div>
    {loading ? <p className="spark-load" role="status">正在读取打卡记录…</p> : error ? <p className="spark-load" role="alert">{error}<button onClick={onRetry}>重新读取</button></p> : <div className="spark-records"><div><span>最长连续</span><strong>{stats.longest}</strong><small>天连续学习</small></div><SparkIcon muted={!stats.todayChecked}/><div><span>当前连续</span><strong>{stats.current}</strong><small>天连续学习</small></div></div>}
    <section className="spark-month" aria-label={`${year}年${index + 1}月打卡日历`}>
      <div className="spark-month-nav"><button aria-label="上个月" onClick={() => setMonth(new Date(year, index - 1, 1))}>‹</button><h3>{year} 年 {index + 1} 月</h3><button aria-label="下个月" disabled={!canNext} onClick={() => setMonth(new Date(year, index + 1, 1))}>›</button></div>
      <div className="spark-calendar-grid">{labels.map(label => <span className="spark-weekday" key={label}>{label.slice(1)}</span>)}
        {Array.from({ length: first }, (_, n) => <span key={`blank-${n}`} aria-hidden="true"/>)}
        {Array.from({ length }, (_, n) => {
          const key = toKey(new Date(year, index, n + 1)), done = checked.has(key), isToday = key === today
          const prev = checked.has(toKey(addDays(fromKey(key), -1))) && (first + n) % 7 !== 0 && n > 0
          const next = checked.has(toKey(addDays(fromKey(key), 1))) && (first + n) % 7 !== 6 && n < length - 1
          return <span key={key} aria-current={isToday ? 'date' : undefined} aria-label={`${key}${isToday ? ' 今天' : ''}${done ? ' 已打卡' : ' 未打卡'}`} className={`spark-day ${done ? 'is-checked' : ''} ${isToday ? 'is-today' : ''} ${key > today ? 'is-future' : ''} ${prev ? 'joins-prev' : ''} ${next ? 'joins-next' : ''}`}><span>{n + 1}</span></span>
        })}
      </div>
    </section>
    <div className="spark-calendar-legend"><span><i/> 已打卡</span><span><i/> 今天</span></div>
    <p className="spark-calendar-note">每日完成任意一组单词即可打卡<br/>每天凌晨 4 点开启新的学习日</p>
  </Modal>
}

export default function WordSpark({ username, today = toStudyKey() }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let alive = true
    const update = () => {
      const local = localWordGrowth()
      if (alive && local) { setState(local); setLoading(false); setError('') }
    }
    update()
    wordGrowth(true).then(value => { if (alive) { setState(value); setError('') } }).catch(e => { if (alive) setError(e.message || '打卡记录暂时无法读取') }).finally(() => { if (alive) setLoading(false) })
    const storage = () => { update() }
    window.addEventListener('study-growth-changed', update)
    window.addEventListener('study-word-sync-changed', update)
    window.addEventListener('study-storage-changed', storage)
    return () => { alive = false; window.removeEventListener('study-growth-changed', update); window.removeEventListener('study-word-sync-changed', update); window.removeEventListener('study-storage-changed', storage) }
  }, [username, today, retry])
  const stats = wordSparkStats(state, today)
  return <><button type="button" className={`word-spark-entry ${stats.todayChecked ? 'is-lit' : ''}`} onClick={() => setOpen(true)} aria-label={loading ? '连续学习，正在读取' : error && !state ? '查看连续学习，记录读取失败' : `连续打卡 ${stats.current} 天，${stats.todayChecked ? '今日已打卡' : '今日待续上'}`} title="查看连续学习日历"><SparkIcon muted={!stats.todayChecked}/><span>{loading || error && !state ? '—' : `${stats.current} 天`}</span></button>{open && <SparkCalendar stats={stats} today={today} onClose={() => setOpen(false)} loading={loading} error={state ? '' : error} onRetry={() => { setLoading(true); setError(''); setRetry(n => n + 1) }}/>}</>
}
