import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { scoredPromptParts, scoreTone } from '../lib/recordingPrompt'
import { playReadAloud, stopReadAloud, subscribeReadAloud, readAloudSnapshot } from '../lib/readAloud'

export default function RecordingPrompt({ item, assessment, suspended }) {
  const id = useId()
  const owner = `recording-word:${id}:${item.id}`
  const [selected, setSelected] = useState(null)
  const state = useSyncExternalStore(subscribeReadAloud, readAloudSnapshot)
  const parts = scoredPromptParts(item.stem, assessment)
  useEffect(() => () => stopReadAloud(owner), [owner])
  useEffect(() => { if (suspended) stopReadAloud(owner) }, [suspended, owner])

  const speak = (text, index) => {
    if (suspended) return
    setSelected(index)
    void playReadAloud([{ key: `word${index}`, text, lang: 'en-US' }], owner, { activate: false })
  }

  return <>
    <div className="practice-scored-prompt"><h1 aria-label={item.stem}>{parts.map((part, index) => /^[A-Za-z]/.test(part.text)
      ? <button key={index} type="button" className={`${part.tone ? `practice-word-score ${part.tone} ` : ''}practice-prompt-word`}
        disabled={suspended} aria-label={`朗读单词 ${part.text}`} title={`点击朗读 ${part.text}`}
        data-playing={state.playing && state.owner === owner && selected === index ? 'true' : undefined}
        onClick={() => speak(part.text, index)}>{part.text}</button>
      : <span key={index}>{part.text}</span>)}</h1>
      {assessment && <span className={`practice-score-ring ${scoreTone(assessment.score)}`} role="status" aria-label={`朗读总分 ${assessment.score} 分`}>{Number.isInteger(assessment.score) ? assessment.score : assessment.score.toFixed(1)}</span>}
    </div>
    {parts.some(part => /^[A-Za-z]/.test(part.text)) && <small className="practice-word-hint">点击英文单词听发音</small>}
    {state.resultOwner === owner && state.error && <small role="status">{state.error}</small>}
  </>
}
