import { useEffect, useRef, useState } from 'react'
import { cloudSyncStatus } from '../store/cloudSync'
import { getGrowth, getStorageMode } from '../store/growth'
import { flushWordAnswers, wordSyncStatus } from '../store/wordAnswerOutbox'
import { isAdminActing } from '../lib/auth'
import { cachedGrowthRecord } from '../lib/growthStorage'

export default function CloudSyncStatus({ username }) {
  const wordBatch = useRef({ total: 0, previous: 0 })
  const [retrying, setRetrying] = useState(false)
  const [status, setStatus] = useState(() => readStatus())
  function readStatus() {
    const words = wordSyncStatus()
    const batch = wordBatch.current
    // Extend the current batch if more answers arrive while uploading.
    if (words.pending > batch.previous) {
      if (!batch.previous) batch.total = words.pending
      else batch.total += words.pending - batch.previous
    }
    batch.previous = words.pending
    let localPending = false
    try {
      const row = cachedGrowthRecord(username)
      localPending = !isAdminActing() && !!row && row.synced !== true
    } catch { localPending = !isAdminActing() }
    return { words, cloud: cloudSyncStatus(username), localPending, offline: navigator.onLine === false, mode: getStorageMode() }
  }
  useEffect(() => {
    const update = () => setStatus(readStatus())
    const events = ['study-word-sync-changed', 'study-cloud-sync-changed', 'study-growth-changed', 'online', 'offline', 'study-storage-changed']
    events.forEach(name => window.addEventListener(name, update))
    update()
    void flushWordAnswers()
    return () => events.forEach(name => window.removeEventListener(name, update))
  }, [username])
  const { words, cloud, localPending, offline, mode } = status
  const queued = words.pending > 0 || words.syncing
  const total = queued ? wordBatch.current.total : cloud.total
  const completed = queued ? Math.max(0, total - words.pending) : cloud.completed
  const busy = !offline && (queued && words.syncing || cloud.active > 0 || cloud.checking > 0 && localPending || retrying)
  const failed = !!(words.error && words.pending || cloud.failures || cloud.checkError)
  const waiting = localPending || mode !== 'cloud' || words.pending > 0
  const verified = !offline && cloud.checked && !waiting && !failed && !cloud.active && !queued
  const state = offline ? 'offline' : busy ? 'uploading' : failed ? 'error' : verified ? 'synced' : waiting ? 'waiting' : 'checking'
  const percent = verified ? 100 : total ? Math.min(99, Math.round(completed / total * 100)) : 0
  const title = { uploading: '正在同步学习记录', synced: '学习记录已同步', offline: '离线 · 等待联网', error: '部分记录尚未同步', waiting: '学习记录待上传', checking: '正在确认云端记录' }[state]
  const detail = queued ? `已上传 ${completed} / ${total} 条记录` : cloud.active || cloud.failures ? `已上传 ${completed} / ${total} 项保存` : verified ? '已保存到云端' : offline ? '联网后自动继续同步' : localPending || mode !== 'cloud' ? '本机记录等待云端确认' : '正在连接云端…'
  // Only the durable word outbox and legacy profile can safely be retried.
  const canRetry = !busy && !offline && (words.pending > 0 || localPending || cloud.checkError || !cloud.checked)
  const retry = async () => {
    setRetrying(true)
    try { await getGrowth(); await flushWordAnswers() } catch { /* stores publish the failure */ }
    finally { setRetrying(false); setStatus(readStatus()) }
  }
  return <div className={`home-cloud-sync home-cloud-sync--${state}`} data-state={state} title={failed ? `${words.error || cloud.error}。未保存的任务请重新提交。` : undefined}>
    <div className="home-cloud-sync-top">
      <span className="home-cloud-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 34H12a8 8 0 0 1-1-16 12 12 0 0 1 23-3 9.5 9.5 0 0 1 2 19h-2"/><g className="home-cloud-upload">{state === 'synced' ? <path d="m18 28 5 5 9-10"/> : <path d="M24 36V23m-5 5 5-5 5 5"/>}</g></svg></span>
      <div className="home-cloud-copy" role="status" aria-live="polite"><strong>{title}</strong><span>{detail}</span></div>
      {(busy || verified || queued || cloud.failures > 0) && <b className="home-cloud-percent">{percent}%</b>}
    </div>
    <div className="home-cloud-track" role="progressbar" aria-label="学生记录上传进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={state === 'checking' ? undefined : percent} aria-valuetext={`${title}，${detail}`}><span style={{ width: `${percent}%` }}/></div>
    {canRetry && <button type="button" onClick={retry}>重新同步</button>}
    {cloud.failures > 0 && !queued && !localPending && <small>未保存的任务请重新提交</small>}
  </div>
}
