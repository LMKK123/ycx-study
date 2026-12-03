import { useState } from 'react'
import { fromKey } from '../utils/date'
import { accuracyTone } from '../lib/wordInsights'
import { WordActivityChart } from './WordInsights'
import './WordLearningOverview.css'

function dayDescription(day) {
  if (day.future) return '尚未开始'
  if (day.total) return `已背完 ${day.completed} / ${day.total} 个${day.complete ? ' · 全部完成' : ''}`
  return day.count ? `学习了 ${day.count} 个单词` : '暂无背诵记录'
}

export default function WordLearningOverview({ data, loading, error, onCourse }) {
  const [selectedDate, setSelectedDate] = useState('')
  const ready = !!data && !loading && !error
  const month = data?.month || []
  const first = month.length ? fromKey(month[0].date) : null
  const offset = first ? (first.getDay() + 6) % 7 : 0
  const selected = month.find(day => day.date === (selectedDate || data?.todayKey))
  const message = error ? `统计暂时无法读取：${error}` : '正在读取学习记录…'
  return <div className="word-learning-overview">
    <section className="word-activity-strip" aria-label="背诵活动">
      <div className="word-weekly-activity">
        <div className="word-insight-heading"><div><span className="eyebrow">LEARNING ACTIVITY</span><h2>近七天背诵量</h2></div><span className="word-insight-unit">单位：个单词</span></div>
        {ready ? <WordActivityChart trend={data.trend} /> : <p className="word-insight-empty" role="status">{message}</p>}
      </div>
      <div className="word-monthly-activity">
        <div className="word-insight-heading"><div><span className="eyebrow">THIS MONTH</span><h2>本月背诵打卡</h2></div>{first && <span className="word-month-label">{first.getFullYear()} 年 {first.getMonth() + 1} 月</span>}</div>
        {ready ? <>
          <div className="word-month-calendar">
            <div className="word-month-weekdays" aria-hidden="true">{['一', '二', '三', '四', '五', '六', '日'].map(day => <span key={day}>{day}</span>)}</div>
            <div className="word-month-grid" aria-label="本月每日背诵完成情况">
              {Array.from({ length: offset }, (_, index) => <span className="word-month-spacer" key={`space-${index}`} />)}
              {month.map(day => <button type="button" key={day.date} className={`word-month-cell level-${day.level}${day.future ? ' future' : ''}${day.date === data.todayKey ? ' today' : ''}`}
                title={`${day.date} · ${dayDescription(day)}`} aria-label={`${day.date}，${dayDescription(day)}`} aria-pressed={selected?.date === day.date} onClick={() => setSelectedDate(day.date)}>{fromKey(day.date).getDate()}</button>)}
            </div>
          </div>
          <p className="word-month-detail" role="status">{selected ? `${fromKey(selected.date).getMonth() + 1}月${fromKey(selected.date).getDate()}日 · ${dayDescription(selected)}` : '点击格子查看当天进度'}</p>
          <div className="word-month-legend"><span>未背</span>{[0, 1, 2, 3, 4].map(level => <i key={level} className={`level-${level}`} />)}<span>全部背完</span></div>
        </> : <p className="word-insight-empty">{message}</p>}
      </div>
    </section>
    <div className="word-number-cards">
      <section className="word-number-card" aria-label="今日正确率">
        <h2>今日正确率是：</h2>
        <div className={`word-stat-number tone-${ready ? accuracyTone(data.todayAccuracy) : 'empty'}`}>{ready && data.todayAccuracy != null ? <>{data.todayAccuracy}<span>%</span></> : '—'}</div>
        <p>{!ready ? message : data.todayAttempts ? `今日 ${data.todayAttempts} 次作答` : '今日暂无作答记录'}</p>
      </section>
      <section className="word-number-card" aria-label="累计背诵单词数">
        <h2>已经背了多少单词：</h2>
        <div className={`word-stat-number tone-${ready ? 'blue' : 'empty'}`}>{ready ? data.learnedCount.toLocaleString('zh-CN') : '—'}{ready && <span>个</span>}</div>
        <p>{ready ? '累计学习单词数 · 重复复习只计一次' : message}</p>
      </section>
    </div>
    <div className="word-course-shortcut"><button type="button" onClick={onCourse}>进入课内默写 →</button></div>
  </div>
}
