import { fromKey, toStudyKey } from '../utils/date'
import ExerciseDateMistakes from './ExerciseDateMistakes'
import './ExerciseDashboard.css'

export default function ExerciseDashboard({ dateKey = toStudyKey(), activity, loading, error, onRetry, onPractice, onMistakes, onDailyReview, classroom = false, children }) {
  const days = activity?.days || []
  const maxCount = Math.max(1, ...days.map(day => day.correct + day.wrong))
  const tickStep = Math.max(1, Math.ceil(maxCount / 4))
  const scale = tickStep * 4
  const ticks = Array.from({ length: 5 }, (_, index) => (4 - index) * tickStep)

  return <main className="exercise-dashboard">
    <div className="exercise-dashboard-intro">
      <span>{classroom ? 'CLASSROOM PRACTICE' : 'DAILY PRACTICE'}</span>
      <h1>{classroom ? '这一课，一起练一练。' : '今天，练一点新本领。'}</h1>
      <p>{classroom ? '在下方选择已导入的模块，接着未完成的题目练习。答题进度自动保存。' : '再次进入会接着未完成的题目练习。已提交的进度云端保存，未提交内容在本机保留。'}</p>
    </div>

    {!classroom && <div className="exercise-dashboard-actions">
      <button className="primary" onClick={onPractice}>开始今日练习 <span aria-hidden="true">→</span></button>
      <button onClick={onMistakes}>错题复习</button>
      <button onClick={onDailyReview}>今日复习计划</button>
    </div>}

    {error && <div className="exercise-dashboard-error" role="alert">记录加载失败：{error} <button onClick={onRetry}>重试</button></div>}

    <div className="exercise-activity-layout">
    <section className="exercise-activity-panel" aria-labelledby="exercise-chart-title">
      <div className="exercise-activity-heading"><div><span>LAST 7 DAYS</span><h2 id="exercise-chart-title">最近七天练习</h2></div><div className="exercise-chart-legend"><span><i className="correct" />正确</span><span><i className="wrong" />错误</span></div></div>
      <div className="exercise-chart-axis-title">完成题数</div>
      {loading ? <p className="exercise-activity-empty">正在读取近七天记录…</p> :
        <div className="exercise-chart" role="img" aria-label={`近七天完成题数：${days.map(day => `${day.date} 正确 ${day.correct} 题，错误 ${day.wrong} 题`).join('；')}`}>
          <div className="exercise-chart-y-axis" aria-hidden="true">{ticks.map(tick => <span key={tick}>{tick}</span>)}</div>
          <div className="exercise-chart-plot">
            <div className="exercise-chart-grid" aria-hidden="true">{ticks.map(tick => <span key={tick} />)}</div>
            <div className="exercise-chart-columns">{days.map((day, index) =>
              <div className="exercise-chart-column" key={day.date}>
                <div className="exercise-chart-stack" title={`${day.date}：正确 ${day.correct} 题，错误 ${day.wrong} 题`}>
                  {day.correct > 0 && <span className="correct" style={{ height: `${day.correct / scale * 100}%` }} />}
                  {day.wrong > 0 && <span className="wrong" style={{ height: `${day.wrong / scale * 100}%` }} />}
                </div>
                <span className="exercise-chart-date">{index === 6 ? '今天' : `${fromKey(day.date).getMonth() + 1}/${fromKey(day.date).getDate()}`}</span>
              </div>
            )}</div>
          </div>
        </div>}
    </section>
    <ExerciseDateMistakes key={`${dateKey}:${classroom}`} dateKey={dateKey} scope={classroom ? 'classroom' : 'daily'} refreshKey={activity} />
    </div>
    {children}
  </main>
}
