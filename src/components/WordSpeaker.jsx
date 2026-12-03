import { useState, useSyncExternalStore } from 'react'
import { playReadAloud, subscribeReadAloud, readAloudSnapshot } from '../lib/readAloud'

export async function playWord(word) {
  const result = await playReadAloud([{ key: 'word', text: word?.spelling || '', label: word?.spelling || '单词' }], `word-speaker:${word?.id || word?.spelling}`, { activate: false })
  if (result?.error) throw new Error(result.error)
}

export default function WordSpeaker({ word, compact = false }) {
  const [playing, setPlaying] = useState(false)
  const state = useSyncExternalStore(subscribeReadAloud, readAloudSnapshot)
  const owner = `word-speaker:${word?.id || word?.spelling}`
  const error = state.resultOwner === owner ? state.error : ''

  const speak = async (event) => {
    event?.stopPropagation?.()
    if (playing || !word?.spelling) return
    setPlaying(true)
    try {
      await playWord(word)
    } catch {
      // The shared snapshot displays failures from manual and automatic playback.
    } finally {
      setPlaying(false)
    }
  }

  return (
    <> <button
      type="button"
      className={`word-speaker${compact ? ' compact' : ''}${playing ? ' playing' : ''}`}
      onClick={speak}
      aria-label={`朗读 ${word?.spelling || '单词'}`}
      title="网易有道词典发音"
      disabled={playing}
    >
      {playing ? '•••' : '🔊'}
    </button>{error && <small role="status">{error}</small>}</>
  )
}
