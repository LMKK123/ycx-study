import { useEffect, useRef, useState } from 'react'
import { canAssessSegment, readAloudSegments, stopReadAloud } from '../lib/readAloud'
import { observeRecordingLevel } from '../lib/recordingLevel'
import { recordingToPcm } from '../lib/iseAudio'
import { assessPronunciation } from '../store/pronunciation'

const time = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export default function ExerciseRecording({ item, busy, onSubmit, onNext, last, answered, onAssessment, onActivity }) {
  const [phase, setPhase] = useState('idle')
  const [clip, setClip] = useState(null)
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState('')
  const [scoreError, setScoreError] = useState('')
  const session = useRef(null), generation = useRef(0), clipUrl = useRef(null)
  const submitting = useRef(false), player = useRef(null), holding = useRef(false), request = useRef(null)
  const pendingScore = useRef(null)
  const segments = readAloudSegments(item).filter(canAssessSegment)
  const text = segments.map(segment => segment.word || segment.spokenText || segment.text).join(' ')
  const segment = text ? { key: 'recording', text, label: '跟读' } : null
  const limit = segment ? 60 : 180
  const active = ['requesting', 'recording', 'stopping', 'assessing'].includes(phase)
  useEffect(() => { onActivity?.(active); return () => onActivity?.(false) }, [active, onActivity])

  const release = current => {
    clearInterval(current?.timer)
    current?.stopLevel?.()
    current?.stream?.getTracks().forEach(track => track.stop())
  }
  const discard = () => {
    generation.current++; holding.current = false
    request.current?.abort()
    const current = session.current
    session.current = null
    if (current) {
      current.recorder.onstop = current.recorder.ondataavailable = current.recorder.onerror = null
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      release(current)
    }
    player.current?.pause()
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current)
    clipUrl.current = null
  }
  useEffect(() => () => discard(), [])

  const cancel = () => {
    if (!holding.current) return
    discard(); setClip(null); setSeconds(0); setLevel(0); setPhase('idle'); setError('录音已取消，请重新按住录制。')
  }
  useEffect(() => {
    const hidden = () => { if (document.hidden) cancel() }
    window.addEventListener('blur', cancel); document.addEventListener('visibilitychange', hidden)
    return () => { window.removeEventListener('blur', cancel); document.removeEventListener('visibilitychange', hidden) }
  }, [])

  const assess = async (recording, ticket) => {
    if (!segment) { setPhase('ready'); return }
    setPhase('assessing'); setScoreError('')
    const controller = new AbortController(); request.current = controller
    const timeout = setTimeout(() => controller.abort(), 100000)
    try {
      if (pendingScore.current) {
        await pendingScore.current.save()
        if (ticket === generation.current) pendingScore.current = null
        return
      }
      const payload = await recordingToPcm(recording.blob)
      if (ticket !== generation.current) return
      const result = await assessPronunciation(payload, item, segment, controller.signal)
      if (ticket !== generation.current) return
      onAssessment?.(result.record)
      pendingScore.current = result
      await result.save()
      if (ticket === generation.current) pendingScore.current = null
    } catch (error) {
      if (ticket !== generation.current) return
      setScoreError(pendingScore.current ? `分数保存失败：${error.message}，请重试保存。` : error.name === 'AbortError' ? '评分超时，可重试评分。' : `${error.message}，可重试评分。`)
    } finally {
      clearTimeout(timeout)
      if (ticket === generation.current) setPhase('ready')
    }
  }
  const finish = () => {
    if (!holding.current) return
    holding.current = false
    const current = session.current
    if (!current) {
      generation.current++; setPhase('idle'); setError('请允许麦克风后，再次按住录音。'); return
    }
    if (current.recorder.state !== 'recording') return
    setPhase('stopping'); setLevel(0)
    clearInterval(current.timer)
    current.recorder.stop()
    release(current)
  }
  const start = async () => {
    if (busy || answered || active || submitting.current) return
    discard(); stopReadAloud(); holding.current = true
    pendingScore.current = null
    const ticket = generation.current
    setClip(null); setSeconds(0); setLevel(0); setError(''); setScoreError(''); setPhase('requesting'); onAssessment?.(null)
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      holding.current = false; setError('当前浏览器无法录音，请使用支持录音的浏览器并通过 HTTPS 打开。'); setPhase('idle'); return
    }
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      if (ticket !== generation.current || !holding.current) { stream.getTracks().forEach(track => track.stop()); return }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const current = { recorder, stream, chunks: [], started: 0, timer: null, stopLevel: observeRecordingLevel(stream, setLevel) }
      session.current = current
      recorder.ondataavailable = event => { if (event.data.size) current.chunks.push(event.data) }
      recorder.onerror = () => { if (ticket === generation.current) { discard(); setClip(null); setLevel(0); setPhase('idle'); setError('录音中断，请重新录制。') } }
      recorder.onstop = () => {
        release(current)
        if (ticket !== generation.current) return
        session.current = null
        const duration = Math.min(limit, (Date.now() - current.started) / 1000)
        const blob = new Blob(current.chunks, { type: recorder.mimeType || current.chunks[0]?.type || 'audio/webm' })
        if (!blob.size || duration < .6) { setPhase('idle'); setError('录音太短，请按住至少 0.6 秒后松开。'); return }
        const url = URL.createObjectURL(blob)
        clipUrl.current = url
        const recording = { blob, duration, url }
        setClip(recording); setSeconds(Math.ceil(duration))
        void assess(recording, ticket)
      }
      recorder.start(150); current.started = Date.now(); setPhase('recording')
      current.timer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - current.started) / 1000)
        setSeconds(Math.min(limit, elapsed))
        if (elapsed >= limit) finish()
      }, 100)
    } catch (err) {
      stream?.getTracks().forEach(track => track.stop())
      if (ticket !== generation.current) return
      discard(); setLevel(0); setPhase('idle')
      setError(err.name === 'NotAllowedError' ? '麦克风权限未开启，请在浏览器中允许麦克风后重试。'
        : err.name === 'NotFoundError' ? '未找到麦克风，请连接麦克风后重试。' : '无法启动录音，请检查麦克风后重试。')
    }
  }
  const submit = async () => {
    if ((!clip && !answered) || busy || active || submitting.current) return
    submitting.current = true; player.current?.pause()
    try { if (answered) await onNext(); else await onSubmit(clip) }
    finally { submitting.current = false }
  }
  return <section className="practice-recording" aria-label="录音作答">
    <div className="practice-recording-stage">
      <button type="button" className={`practice-record-orb ${phase === 'recording' ? 'recording' : ''} ${['assessing', 'stopping'].includes(phase) ? 'processing' : ''}`}
        style={{ '--record-scale': phase === 'recording' ? 1.08 + level * .45 : 1, '--record-level': level }}
        disabled={busy || answered || ['stopping', 'assessing'].includes(phase)}
        aria-label={clip ? '重新录制' : '按住录音'} aria-pressed={phase === 'recording'}
        onContextMenu={e => e.preventDefault()}
        onPointerDown={e => { if (e.button !== 0 || !e.isPrimary) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); void start() }}
        onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}
        onKeyDown={e => { if ([' ', 'Enter'].includes(e.key) && !e.repeat) { e.preventDefault(); void start() } }}
        onKeyUp={e => { if ([' ', 'Enter'].includes(e.key)) { e.preventDefault(); finish() } }} onBlur={cancel}>
        {['assessing', 'stopping'].includes(phase) ? <svg className="practice-record-spinner" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9" /></svg>
          : clip ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2.6 8.4M3 4v6h6" /></svg>
          : <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></svg>}
      </button>
    </div>
    <div className="practice-recording-caption" role="status">{phase === 'recording' ? `松开完成 · ${time(seconds)}` : phase === 'requesting' ? '请允许使用麦克风' : phase === 'stopping' ? '正在整理录音…' : phase === 'assessing' ? '正在评分…' : clip ? '按住重新录制' : '按住说话，松开完成'}</div>
    {error && <p className="exercise-error" role="alert">{error}</p>}
    {clip && <audio ref={player} key={clip.url} src={clip.url} controls preload="metadata" aria-label="试听本题录音" />}
    {scoreError && <div className="practice-recording-score-error"><p role="status">{scoreError}</p><button type="button" disabled={active || busy} onClick={() => void assess(clip, generation.current)}>{pendingScore.current ? '重试保存分数' : '重试评分'}</button></div>}
    <button type="button" className="practice-continue" disabled={busy || (!answered && (!clip || phase !== 'ready'))} onClick={submit}>{busy ? '正在暂存录音…' : last ? '完成练习' : '下一个'} <span aria-hidden="true">→</span></button>
  </section>
}
