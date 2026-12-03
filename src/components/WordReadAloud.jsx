import { useSyncExternalStore } from 'react'
import { playReadAloud, readAloudSegments, subscribeReadAloud, readAloudSnapshot } from '../lib/readAloud'
import './ReadAloudPanel.css'

export function wordReadAloudItem(word) {
  return {
    id: word.id, itemType: 'study_card', wordId: word.id,
    readAloud: word.readAloud ?? { segments: [
      { key: 'word', text: word.spelling, label: '英文单词', lang: 'en-US' },
      ...(word.phonetic ? [{ key: 'phonetic', text: word.phonetic, label: '音标', word: word.spelling }] : []),
      ...(word.chinese ? [{ key: 'meaning', text: word.chinese, label: '中文释义', lang: 'zh-CN' }] : [])
    ] },
    // New-word cards read these configured segments by default. Imported
    // exercise packages keep their separate legacy default of no autoplay.
    autoPlay: word.autoPlay ?? true
  }
}

export default function PhoneticSpeaker({ word }) {
  const state = useSyncExternalStore(subscribeReadAloud, readAloudSnapshot)
  const item = wordReadAloudItem(word)
  const segment = readAloudSegments(item).find(segment => segment.key === 'phonetic')
  const owner = `readaloud:${item.id}`
  return word.phonetic ? <button type="button" className="readaloud-phonetic" aria-label={`朗读音标对应单词 ${word.spelling}`}
    disabled={!segment} aria-pressed={state.playing && state.owner === owner}
    onClick={() => playReadAloud([segment], owner)}>{word.phonetic} <span aria-hidden="true">🔊</span></button> : <small>音标待补充</small>
}
