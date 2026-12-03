import { useLayoutEffect, useRef, useState } from 'react'
import { recordWordRecall } from '../store/wordAnswerOutbox'
import './WordRecallOptions.css'

// Key this component by question so revealing choices never carries to the next word.
export default function WordRecallOptions({ children, answered = false, disabled = false, word, prompt = '先在心里想一想中文意思' }) {
  const [revealed, setRevealed] = useState(false)
  const started = useRef(0)
  useLayoutEffect(() => { started.current = performance.now() }, [])
  const reveal = () => {
    const seconds = Math.max(0, Math.round((performance.now() - started.current) / 100) / 10)
    setRevealed(true)
    if (word?.id && word?.spelling) void recordWordRecall(word, seconds).catch(console.error)
  }

  if (revealed || answered) return children

  return (
    <div className="word-recall-step">
      <p>{prompt}</p>
      <button className="primary-action word-recall-reveal" disabled={disabled} onClick={reveal}>
        想好了，显示选项
      </button>
    </div>
  )
}
