import { useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'

// Full-screen celebration when a red-flower day is opened.
// Auto-dismisses after a few seconds; tap anywhere to skip.
const PETALS = ['🌺', '🌸', '💮', '✨', '🌟', '💖', '🎀']

export default function FlowerCelebration({ title, subtitle, onClose }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 4200)
    return () => window.clearTimeout(timer)
  }, [onClose])

  // Random petal rain, generated once per celebration.
  const petals = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        emoji: PETALS[i % PETALS.length],
        left: Math.random() * 100,
        delay: Math.random() * 1.6,
        duration: 2.4 + Math.random() * 2,
        size: 15 + Math.random() * 20,
        sway: Math.random() > 0.5 ? 1 : -1
      })),
    []
  )

  return createPortal(
    <div className="flower-celebrate" onClick={onClose} role="dialog" aria-label="小红花奖励">
      {petals.map((p, i) => (
        <span
          key={i}
          className="fc-petal"
          style={{
            left: `${p.left}%`,
            fontSize: p.size,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            '--sway': p.sway
          }}
        >
          {p.emoji}
        </span>
      ))}

      <div className="fc-center">
        <div className="fc-stage">
          <div className="fc-rays" />
          <div className="fc-ring" />
          <div className="fc-flower">🌺</div>
          <span className="fc-spark s1">✨</span>
          <span className="fc-spark s2">⭐</span>
          <span className="fc-spark s3">✨</span>
        </div>
        <div className="fc-title">{title}</div>
        <div className="fc-sub">{subtitle}</div>
        <div className="fc-hint">点一下屏幕继续</div>
      </div>
    </div>,
    document.body
  )
}
