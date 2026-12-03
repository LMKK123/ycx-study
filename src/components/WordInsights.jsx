import { useMemo, useState } from 'react'
import { fromKey, weekdayLabel } from '../utils/date'
import Modal from './Modal'
import { compareWordDays } from '../lib/wordInsights'
import { formatStability } from '../lib/wordMemory'
import './WordInsights.css'

function WordRow({ entry, rank, comparisonDate }) {
  return <div className="word-insight-row">
    {rank && <span className="word-insight-rank">{rank}</span>}
    <div className="word-insight-name"><strong>{entry.word.spelling}</strong><small>{entry.word.chinese}</small></div>
    <div className="word-insight-strength">
      <strong>{entry.memory.label}</strong>
      {entry.memory.stabilityDays != null && <small>稳定性 {formatStability(entry.memory.stabilityDays)}</small>}
      {entry.memory.recall != null && <small>预计回忆 {(entry.memory.recall * 100).toFixed(1)}%</small>}
    </div>
    {entry.change != null && Math.abs(entry.change) >= .05 && <span className={`word-insight-gain${entry.change < 0 ? ' down' : ''}`}>{comparisonDate ? '前一天' : '昨日'}稳定性<br />{formatStability(entry.yesterday.stabilityDays)}</span>}
  </div>
}

export function WordActivityChart({ trend = [] }) {
  const axisMax = Math.ceil(Math.max(10, ...trend.map(day => day.count)) / 10) * 10
  return <div className="word-insight-chart" role="img" aria-label={`近七天每日背词量：${trend.map(day => `${day.date} ${day.count} 个`).join('，')}`}>
    <span className="word-insight-axis-title">背词量</span>
    <div className="word-insight-yaxis"><span>{axisMax}</span><span>{axisMax / 2}</span><span>0</span></div>
    <div className="word-insight-plot">
      <div className="word-insight-gridline top" /><div className="word-insight-gridline middle" /><div className="word-insight-gridline bottom" />
      {trend.map(day => <div className="word-insight-day" key={day.date} title={`${day.date} · ${day.count} 个单词`}>
        <div className="word-insight-bar-area" style={{ '--bar-height': `${day.count / axisMax * 100}%` }}><span className="word-insight-bar-value">{day.count}</span><span className="word-insight-bar" /></div>
        <small>{weekdayLabel(fromKey(day.date))}</small>
      </div>)}
    </div>
  </div>
}

export default function WordInsights({ data, loading, error }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [onlyImproved, setOnlyImproved] = useState(false)
  const [selectedDate, setSelectedDate] = useState('')
  const comparisonDate = selectedDate || data?.todayKey || ''
  const comparisonEntries = useMemo(() => data ? compareWordDays(data.history.words, data.history.states, data.history.logs, comparisonDate, data.todayKey, data.history.options) : [], [data, comparisonDate])
  const rows = useMemo(() => comparisonEntries.filter(entry => {
    if (onlyImproved && entry.change <= 0) return false
    const term = query.trim().toLocaleLowerCase()
    return !term || entry.word.spelling.toLocaleLowerCase().includes(term) || entry.word.chinese.includes(term)
  }), [comparisonEntries, onlyImproved, query])
  const improvedCount = comparisonEntries.filter(entry => entry.change > 0).length

  return <div className="word-insights-grid">
    <section className="word-insight-card">
      <div className="word-insight-heading"><div><span className="eyebrow">LEARNING ACTIVITY</span><h2>近七天背词量</h2></div><span className="word-insight-unit">单位：个单词</span></div>
      {loading ? <p className="word-insight-empty">正在读取学习记录…</p> : error ? <p className="word-insight-empty">统计暂时无法读取：{error}</p> : <>
        <WordActivityChart trend={data.trend} />
        <div className="word-insight-yesterday"><span>昨日错误率</span><strong>{data.yesterdayErrorRate == null ? '暂无作答' : `${data.yesterdayErrorRate}%`}</strong><small>{data.yesterdayAttempts ? `按昨日 ${data.yesterdayAttempts} 次正式作答计算` : '昨天还没有单词作答记录'}</small></div>
      </>}
    </section>
    <section className="word-insight-card">
      <div className="word-insight-heading"><div><span className="eyebrow">WORDS TO REVISIT</span><h2>单词巩固排行</h2></div><span className="word-insight-unit">优先巩固的十个词</span></div>
      {loading ? <p className="word-insight-empty">正在整理记忆状态…</p> : error ? <p className="word-insight-empty">排行暂时无法读取。</p> : <>
        {data.weakest.length ? <div className="word-insight-list">{data.weakest.map((entry, index) => <WordRow key={entry.word.id} entry={entry} rank={index + 1} />)}</div> : <p className="word-insight-empty">还没有学过的单词，完成一组后就能看到排行。</p>}
        <button className="word-insight-expand" onClick={() => setOpen(true)}>查看全部单词记忆状态 <span>→</span></button>
      </>}
    </section>
    {open && <Modal label="全部单词记忆状态" onClose={() => setOpen(false)} className="word-insight-overlay">
      <div className="word-insight-dialog-header"><div><span className="eyebrow">WORD MEMORY</span><h2>全部单词记忆状态</h2><p>共 {comparisonEntries.length} 个启用的单词 · {improvedCount} 个稳定性比前一天提高</p></div><button aria-label="关闭窗口" onClick={() => setOpen(false)}>×</button></div>
      <div className="word-insight-toolbar"><label className="word-insight-date">选择日期<input type="date" aria-label="选择记忆状态日期" min={data.firstDate} max={data.todayKey} value={comparisonDate} onChange={event => { setSelectedDate(event.target.value); setOnlyImproved(true) }} /></label><input aria-label="搜索单词或中文意思" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索单词或中文意思" /><button className={onlyImproved ? 'active' : ''} onClick={() => setOnlyImproved(value => !value)} aria-pressed={onlyImproved}>只看稳定性提高（{improvedCount}）</button></div>
      <p className="word-insight-explain">稳定性表示预计回忆概率降至 90% 所需的时间；预计回忆概率会随间隔变化。学习中、重新学习的词显示阶段和稳定性。今天显示读取时的估计，历史日期以次日凌晨 4 点前为准；这些指标与今日过关进度独立。</p>
      <div className="word-insight-all-list">{rows.length ? rows.map(entry => <WordRow key={entry.word.id} entry={entry} comparisonDate={comparisonDate !== data.todayKey} />) : <p className="word-insight-empty">这一天没有稳定性提高的单词，或没有符合搜索条件的单词。</p>}</div>
    </Modal>}
  </div>
}
