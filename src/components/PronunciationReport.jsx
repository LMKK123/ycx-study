import { useEffect, useMemo, useState } from 'react'
import { getCurrentUser } from '../lib/auth'
import { getPronunciationRecords } from '../store/pronunciation'
import './PronunciationReport.css'

function scoreTone(score) {
  if (score == null || !Number.isFinite(Number(score))) return 'muted'
  if (Number(score) >= 80) return 'good'
  if (Number(score) >= 60) return 'medium'
  return 'low'
}

function formatTime(record) {
  const value = record.at || (record.date ? `${record.date}T00:00:00` : '')
  if (!value) return '—'
  const time = new Date(value)
  return Number.isNaN(time.getTime()) ? String(record.at || record.date) : time.toLocaleString('zh-CN')
}

export default function PronunciationReport({ dateKey }) {
  const [startDate, setStartDate] = useState(dateKey || '')
  const [endDate, setEndDate] = useState(dateKey || '')
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [accountVersion, setAccountVersion] = useState(0)
  const user = getCurrentUser()

  useEffect(() => {
    const onStorageChange = event => {
      if (event.detail?.keys?.includes('study-helper-session')) setAccountVersion(value => value + 1)
    }
    window.addEventListener('study-storage-changed', onStorageChange)
    return () => window.removeEventListener('study-storage-changed', onStorageChange)
  }, [])

  useEffect(() => {
    setStartDate(dateKey || '')
    setEndDate(dateKey || '')
  }, [dateKey])

  useEffect(() => {
    let active = true
    const requestedUser = user
    setRecords([])
    setLoading(true)
    setError('')
    getPronunciationRecords()
      .then(rows => {
        if (!active || getCurrentUser() !== requestedUser) return
        setRecords(Array.isArray(rows) ? rows.filter(row => row.date >= startDate && row.date <= endDate) : [])
      })
      .catch(err => { if (active && getCurrentUser() === requestedUser) setError(err?.message || String(err)) })
      .finally(() => { if (active && getCurrentUser() === requestedUser) setLoading(false) })
    return () => { active = false }
  }, [startDate, endDate, refreshKey, accountVersion, user])

  const average = useMemo(() => records.length
    ? Math.round(records.reduce((sum, row) => sum + Number(row.score || 0), 0) / records.length * 10) / 10
    : null, [records])

  return (
    <section className="pronunciation-report" aria-labelledby="pronunciation-report-title">
      <header className="pronunciation-report-head">
        <div><small>PRONUNCIATION</small><h2 id="pronunciation-report-title">朗读评分</h2><p>查看所选日期范围内的单词分数。</p></div>
        <div className="pronunciation-report-filters">
          <label>开始日期<input type="date" value={startDate} max={endDate || undefined} onChange={event => setStartDate(event.target.value)} /></label>
          <label>结束日期<input type="date" value={endDate} min={startDate || undefined} onChange={event => setEndDate(event.target.value)} /></label>
          <button type="button" disabled={loading || !startDate || !endDate} onClick={() => setRefreshKey(value => value + 1)}>刷新</button>
        </div>
      </header>
      {error && <div className="pronunciation-report-error" role="alert">加载失败：{error}<button type="button" onClick={() => setRefreshKey(value => value + 1)}>重试</button></div>}
      {loading ? <div className="pronunciation-report-state" role="status">正在加载评分记录…</div> : error ? null : !records.length ? (
        <div className="pronunciation-report-state">所选范围内还没有朗读评分记录。</div>
      ) : <>
        <div className="pronunciation-report-summary">
          <div><strong>{records.length}</strong><span>评分记录</span></div>
          <div><strong>{average}</strong><span>平均分（每次记录）</span></div>
        </div>
        <ul className="pronunciation-word-scores" aria-label="单词评分">
          {records.flatMap((record, index) => {
            const words = record.words?.length ? record.words : [{ text: record.text || '（无文本）', score: record.score }]
            return words.map((word, wordIndex) => <li
              className={`pronunciation-word-score ${scoreTone(word.score)}`}
              key={`${record.id || `${record.itemId}-${record.at}-${index}`}-${wordIndex}`}
              title={`${formatTime(record)} · ${record.text || '（无文本）'}`}
            ><b>{word.text}</b><span>{word.score == null ? '未返回词分' : `${word.score} 分`}</span></li>)
          })}
        </ul>
      </>}
    </section>
  )
}
