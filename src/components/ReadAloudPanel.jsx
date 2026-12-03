import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { readAloudSegments, canAssessSegment, playReadAloud, stopReadAloud, subscribeReadAloud, readAloudSnapshot, refreshReadAloudPreference, setReadAloudAutoPlay } from '../lib/readAloud'
import { recordingToPcm } from '../lib/iseAudio'
import { assessPronunciation, callPronunciationService } from '../store/pronunciation'
import './ReadAloudPanel.css'

export const scoreTone = score => score == null ? 'unknown' : score >= 80 ? 'good' : score >= 60 ? 'fair' : 'poor'
export function PronunciationScore({ record }) {
  return <div className="readaloud-result" aria-label="本次朗读评分">
    <strong className={`readaloud-score ${scoreTone(record.score)}`}>总分 {record.score} / 100</strong>
    <div className="readaloud-words">{record.words.map((word, index) => <span key={index} className={scoreTone(word.score)}>{word.text}<b>{word.score == null ? '未返回词分' : `${word.score} 分`}</b></span>)}</div>
    <small>80 分起绿色 · 60–79.9 分橙色 · 60 分以下红色 · 未返回词分为灰色</small>
  </div>
}

export function HoldToAssess({ item, segment, onActivity, onAssessment, compact = false }) {
  const [service, setService] = useState('loading')
  const [phase, setPhase] = useState('idle')
  const [seconds, setSeconds] = useState(0)
  const [message, setMessage] = useState('')
  const [assessment, setAssessment] = useState(null)
  const [saved, setSaved] = useState(false)
  const session = useRef(null), generation = useRef(0), request = useRef(null), holding = useRef(false)
  const pendingSave = useRef(null)
  const active = ['requesting', 'recording', 'processing', 'saving'].includes(phase)
  useEffect(() => { onActivity?.(active); return () => onActivity?.(false) }, [active, onActivity])
  const release = current => { clearInterval(current?.timer); current?.stream?.getTracks().forEach(track => track.stop()) }
  const discard = () => {
    generation.current++; holding.current = false
    request.current?.abort()
    const current = session.current; session.current = null
    if (current) {
      current.recorder.onstop = current.recorder.ondataavailable = current.recorder.onerror = null
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      release(current)
    }
  }
  const checkService = () => {
    setService('loading')
    const controller = new AbortController(); request.current = controller
    let timedOut = false
    const timeout = setTimeout(() => { timedOut = true; controller.abort() }, 15000)
    controller.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true })
    callPronunciationService({ action: 'status' }, controller.signal)
      .then(result => setService(result.configured ? 'ready' : 'unconfigured'))
      .catch(error => { if (!controller.signal.aborted || timedOut) { setService('error'); setMessage(timedOut ? '检查评分服务超时，请重试' : error.message) } })
      .finally(() => clearTimeout(timeout))
    return controller
  }
  useEffect(() => { const controller = checkService(); return () => { controller.abort(); discard() } }, [])
  const cancel = () => { if (!holding.current) return; discard(); setPhase('idle'); setMessage('已取消录音，未送评分'); setSeconds(0) }
  useEffect(() => {
    const hidden = () => { if (document.hidden) cancel() }
    window.addEventListener('blur', cancel); document.addEventListener('visibilitychange', hidden)
    return () => { window.removeEventListener('blur', cancel); document.removeEventListener('visibilitychange', hidden) }
  }, [])
  const save = async (result, ticket) => {
    setPhase('saving')
    try {
      await result.save()
      if (ticket !== generation.current) return
      pendingSave.current = null; setSaved(true); setPhase('done'); setMessage('评分已保存，可在家长管理中查看')
    } catch (error) {
      if (ticket !== generation.current) return
      setPhase('done'); setMessage(`评分已完成，但记录保存失败：${error.message}。请重试保存`)
    }
  }
  const finish = () => {
    if (!holding.current) return
    holding.current = false
    const current = session.current
    if (!current) { generation.current++; setPhase('idle'); setMessage('录音尚未开始，请允许麦克风后再次按住'); return }
    if (current.recorder.state !== 'recording') return
    clearInterval(current.timer); setPhase('processing'); current.recorder.stop(); current.stream.getTracks().forEach(track => track.stop())
  }
  const start = async () => {
    if (service !== 'ready' || active || !canAssessSegment(segment)) return
    discard(); stopReadAloud(); holding.current = true
    const ticket = generation.current
    setAssessment(null); setSaved(false); pendingSave.current = null
    setMessage(''); setSeconds(0); setPhase('requesting')
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
      holding.current = false; setPhase('idle'); setMessage('当前浏览器无法录音，请通过 HTTPS 使用支持录音的浏览器'); return
    }
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      if (ticket !== generation.current || !holding.current) { stream.getTracks().forEach(track => track.stop()); return }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const current = { recorder, stream, chunks: [], started: Date.now(), timer: null }
      session.current = current
      recorder.ondataavailable = event => { if (event.data.size) current.chunks.push(event.data) }
      recorder.onerror = () => { discard(); setPhase('idle'); setMessage('录音中断，未送评分，请重新录制') }
      recorder.onstop = async () => {
        release(current); session.current = null
        if (ticket !== generation.current) return
        const duration = (Date.now() - current.started) / 1000
        if (duration < .6) { setPhase('idle'); setMessage('录音太短，请按住至少 0.6 秒再松开'); return }
        try {
          const blob = new Blob(current.chunks, { type: recorder.mimeType || 'audio/webm' })
          const payload = await recordingToPcm(blob)
          if (ticket !== generation.current) return
          const controller = new AbortController(); request.current = controller
          const timeout = setTimeout(() => controller.abort(), 100000)
          let result
          try { result = await assessPronunciation(payload, item, segment, controller.signal) }
          finally { clearTimeout(timeout) }
          if (ticket !== generation.current) return
          setAssessment(result.record); setSaved(false); pendingSave.current = result
          onAssessment?.(result.record)
          await save(result, ticket)
        } catch (error) {
          if (ticket !== generation.current) return
          setPhase('idle'); setMessage(error.name === 'AbortError' ? '评分请求超时，未获得分数，请重试' : error.message)
          if (error.code === 'NOT_CONFIGURED') setService('unconfigured')
        }
      }
      recorder.start(150); setPhase('recording')
      current.timer = setInterval(() => {
        const elapsed = (Date.now() - current.started) / 1000
        setSeconds(Math.min(60, elapsed))
        if (elapsed >= 60) finish()
      }, 100)
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop())
      if (ticket !== generation.current) return
      holding.current = false; setPhase('idle')
      setMessage(error.name === 'NotAllowedError' ? '麦克风权限被拒绝，请在浏览器中允许麦克风后重试'
        : error.name === 'NotFoundError' ? '未找到麦克风，请连接设备后重试' : '无法启动麦克风，请检查是否被其他程序占用后重试')
    }
  }
  return <div className="readaloud-assessment">
    <button type="button" className={`readaloud-hold ${phase === 'recording' ? 'recording' : ''}`}
      disabled={service !== 'ready' || ['processing', 'saving'].includes(phase)} aria-label="按住录音评分" aria-pressed={phase === 'recording'}
      onContextMenu={e => e.preventDefault()}
      onPointerDown={e => { if (e.button !== 0 || !e.isPrimary) return; e.preventDefault(); start() }}
      onPointerMove={e => { const bounds = e.currentTarget.getBoundingClientRect(); if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) cancel() }}
      onPointerUp={finish} onPointerLeave={cancel} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={e => { if ([' ', 'Enter'].includes(e.key) && !e.repeat) { e.preventDefault(); start() } }}
      onKeyUp={e => { if ([' ', 'Enter'].includes(e.key)) { e.preventDefault(); finish() } }} onBlur={cancel}>
      {phase === 'recording' ? `● 录音中 ${seconds.toFixed(1)} 秒 · 松开评分` : phase === 'requesting' ? '正在请求麦克风…' : phase === 'processing' ? '正在评测…' : phase === 'saving' ? '正在保存分数…' : '🎙 按住录音评分'}
    </button>
    <small role="status">{service === 'unconfigured' ? '未配置评分服务' : service === 'loading' ? '正在检查评分服务…' : service === 'error' ? '评分服务暂不可用' : '读出上方英文，松开评分，滑出按钮取消；最多 60 秒'}</small>
    {['unconfigured', 'error'].includes(service) && <button type="button" className="readaloud-retry" onClick={checkService}>重新检查评分服务</button>}
    {message && <p role="status" className="readaloud-message">{message}</p>}
    {assessment && <>{compact ? <strong className={`readaloud-score ${scoreTone(assessment.score)}`} aria-label="本次朗读评分">总分 {assessment.score} / 100</strong> : <PronunciationScore record={assessment} />}{!saved && pendingSave.current && <button type="button" disabled={active} onClick={() => save(pendingSave.current, generation.current)}>重试保存分数</button>}</>}
  </div>
}

export default function ReadAloudPanel({ item, onActivity, compact = false, suspended = false }) {
  const segments = useMemo(() => readAloudSegments(item), [item])
  const [selectedKey, setSelectedKey] = useState(segments[0]?.key || '')
  const [preferenceError, setPreferenceError] = useState('')
  const [recordingActive, setRecordingActive] = useState(false)
  const state = useSyncExternalStore(subscribeReadAloud, readAloudSnapshot)
  const owner = `readaloud:${item.id}`
  const selected = segments.find(segment => segment.key === selectedKey) || segments[0]
  const playing = state.playing && state.owner === owner
  const attempted = useRef(false)
  useEffect(() => {
    refreshReadAloudPreference(); attempted.current = false
    return () => stopReadAloud(owner)
  }, [owner])
  useEffect(() => { onActivity?.(playing || recordingActive); return () => onActivity?.(false) }, [playing, recordingActive, onActivity])
  useEffect(() => {
    if (!state.enabled) { attempted.current = false; return }
    if (attempted.current || state.playing || recordingActive || suspended) return
    const automatic = segments.filter(segment => segment.auto)
    if (!automatic.length) return
    attempted.current = true
    playReadAloud(automatic, owner, { automatic: true })
  }, [segments, owner, state.enabled, state.playing, recordingActive, suspended])
  if (!segments.length) return null
  if (compact) return <div className="practice-prompt-audio">
    <button type="button" aria-label={playing ? '停止示范朗读' : '播放示范朗读'} disabled={suspended}
      onClick={() => { attempted.current = true; if (playing) stopReadAloud(owner); else playReadAloud(segments, owner) }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" /></svg>
    </button>
    <label><input type="checkbox" checked={state.enabled} onChange={async e => {
      try { await setReadAloudAutoPlay(e.target.checked); setPreferenceError('') } catch { setPreferenceError('自动播放设置未能保存，请重试') }
    }} />自动播放</label>
    {((state.resultOwner === owner && state.error) || preferenceError) && <small role="status">{preferenceError || state.error}</small>}
  </div>
  return <section className="readaloud-panel" aria-label="朗读与跟读">
    <div className="readaloud-toolbar">
      <button type="button" onClick={() => { if (playing) { attempted.current = true; stopReadAloud(owner) } else playReadAloud(segments, owner) }} aria-pressed={playing}>{playing ? '■ 停止朗读' : '🔊 朗读全部'}</button>
      <label className="readaloud-auto"><input type="checkbox" checked={state.enabled} onChange={async e => {
        try { await setReadAloudAutoPlay(e.target.checked); setPreferenceError('') } catch { setPreferenceError('自动朗读设置未能保存，请重试') }
      }} />自动朗读</label>
    </div>
    {((state.resultOwner === owner && state.error) || preferenceError) && <p role="status">{preferenceError || state.error}</p>}
    <div className="readaloud-segment">
      <label>选择朗读部分<select aria-label="选择朗读部分" value={selected?.key || ''} onChange={e => { stopReadAloud(owner); setSelectedKey(e.target.value) }}>
        {segments.map(segment => <option key={segment.key} value={segment.key}>{segment.label}</option>)}
      </select></label>
      <button type="button" onClick={() => playReadAloud([selected], owner)}>朗读此段</button>
    </div>
    <button type="button" className="readaloud-text" aria-label={`朗读 ${selected.label}`} onClick={() => playReadAloud([selected], owner)}>{selected.text}{selected.word && <small>读作 {selected.word}</small>}</button>
    {canAssessSegment(selected) && <HoldToAssess key={`${item.id}:${selected.key}`} item={item} segment={selected} onActivity={setRecordingActive} />}
  </section>
}
