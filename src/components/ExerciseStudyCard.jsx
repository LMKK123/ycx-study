import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { playReadAloud, readAloudSegments, readAloudSnapshot, stopReadAloud, subscribeReadAloud } from '../lib/readAloud'

const STUDY_CARD_DURATION_MS = 5000

function StudyCardAudio({ item, paused, onActivity }) {
  const segments = useMemo(() => readAloudSegments(item).filter(segment => segment.auto), [item])
  const state = useSyncExternalStore(subscribeReadAloud, readAloudSnapshot)
  const owner = `readaloud:${item.id}`
  const playing = state.playing && state.owner === owner
  const attempted = useRef(false)

  useEffect(() => {
    attempted.current = false
    return () => stopReadAloud(owner)
  }, [owner])
  useEffect(() => {
    onActivity(playing)
    return () => onActivity(false)
  }, [playing, onActivity])
  useEffect(() => {
    if (paused) {
      if (playing) { attempted.current = false; stopReadAloud(owner) }
      return
    }
    if (attempted.current || !segments.length || state.playing) return
    attempted.current = true
    // The card's JSON controls playback; no separate preference or panel is needed.
    playReadAloud(segments, owner, { activate: false })
  }, [paused, playing, segments, owner, state.playing])

  return null
}

function PlayPauseIcon({ playing }) {
  return playing ? (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M10 7v18M22 7v18" />
    </svg>
  ) : (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="m12 8 12 8-12 8Z" />
    </svg>
  )
}

export default function ExerciseStudyCard({ item, onComplete, onOpenImage, renderWordPairSpeaker, durationMs = STUDY_CARD_DURATION_MS, children }) {
  const [playing, setPlaying] = useState(true)
  const [remainingMs, setRemainingMs] = useState(durationMs)
  const [audioActive, setAudioActive] = useState(false)
  const remainingRef = useRef(durationMs)
  const completedRef = useRef(false)
  const completeRef = useRef(onComplete)

  useEffect(() => { completeRef.current = onComplete }, [onComplete])

  useEffect(() => {
    completedRef.current = false
    remainingRef.current = durationMs
    setRemainingMs(durationMs)
    setPlaying(true)
  }, [item.id, durationMs])

  useEffect(() => {
    if (!playing || audioActive || completedRef.current) return undefined

    const startedAt = performance.now()
    const startedWith = remainingRef.current
    let animationFrame = 0
    const tick = (now) => {
      const nextRemaining = Math.max(0, startedWith - (now - startedAt))
      remainingRef.current = nextRemaining
      setRemainingMs(nextRemaining)
      if (nextRemaining === 0) {
        completedRef.current = true
        setPlaying(false)
        completeRef.current()
        return
      }
      animationFrame = requestAnimationFrame(tick)
    }

    animationFrame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animationFrame)
  }, [item.id, playing, audioActive, durationMs])

  const progress = remainingMs / durationMs
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000))
  const togglePlaying = () => {
    if (!completedRef.current) setPlaying(value => !value)
  }

  return (
    <section className="exercise-study-view-card" aria-label="预学卡">
      <div className="exercise-study-panel">
        <div className="exercise-study-view-head">
          <span>预学卡</span>
          <i>{item.targetQuestionNumber ? `第 ${item.targetQuestionNumber} 题预学` : '提前学习'}</i>
        </div>

        {children || <div className="exercise-study-copy">
          <h1>{item.caption || (item.wordPairs?.length ? '先读一读这些单词变化' : '先看图学习，再进入下一题检测')}</h1>
          <p>{item.wordPairs?.length ? '听一听，看看词语前后发生了什么变化。' : item.imageUrl ? '认真观察图片里的重点，下一题就会用到。' : '读一读上面的知识点，下一题就会用到。'}</p>
        </div>}

        {item.imageUrl && (
          <button type="button" className="exercise-study-image" onClick={() => onOpenImage(item.imageUrl)}>
            <img src={item.imageUrl} alt="预学资料" />
            <span>放大查看</span>
          </button>
        )}

        {item.wordPairs?.length > 0 && (
          <div className="exercise-study-word-list">
            {item.wordPairs.map((pair, pairIndex) => (
              <div className="exercise-study-word-row" key={`${pair.left}-${pair.right}-${pairIndex}`}>
                <div className="exercise-study-word-change">
                  <div><strong>{pair.left}</strong><i>→</i><strong>{pair.right}</strong></div>
                  <small>{pair.chinese || '中文待补充'}</small>
                </div>
                {item.readAloud === undefined && pair.readAloud === undefined && renderWordPairSpeaker?.(pair)}
              </div>
            ))}
          </div>
        )}

        <StudyCardAudio item={item} paused={!playing} onActivity={setAudioActive} />
        {!!item.wordPairs?.length && <small className="exercise-study-audio-credit">有道词典 · 英文与中文朗读</small>}
        <div className="exercise-study-mascot" aria-hidden="true"><i /><b /></div>
      </div>

      <footer className="exercise-study-player">
        <button
          type="button"
          className="exercise-study-play-pause"
          onClick={togglePlaying}
          aria-label={playing ? '暂停预学卡' : '继续预学卡'}
          aria-pressed={!playing}
        >
          <PlayPauseIcon playing={playing} />
        </button>
        <div
          className={`exercise-study-countdown${playing ? '' : ' paused'}`}
          role="timer"
          aria-label={`${playing ? '距离自动进入下一题' : '倒计时已暂停'}，剩余 ${seconds} 秒`}
        >
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle className="countdown-track" cx="32" cy="32" r="27" />
            <circle className="countdown-progress" cx="32" cy="32" r="27" pathLength="100" style={{ strokeDashoffset: 100 - progress * 100 }} />
          </svg>
          <span>{playing ? seconds : '↻'}</span>
        </div>
      </footer>
    </section>
  )
}
