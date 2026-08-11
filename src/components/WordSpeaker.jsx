import { useState } from 'react'

function browserSpeak(text) {
  return new Promise((resolve, reject) => {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      reject(new Error('当前浏览器不支持语音朗读'))
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-US'
    utterance.rate = 0.82
    utterance.pitch = 1
    const voices = window.speechSynthesis.getVoices()
    utterance.voice = voices.find((voice) => voice.lang?.toLowerCase().startsWith('en-us')) ||
      voices.find((voice) => voice.lang?.toLowerCase().startsWith('en')) || null
    utterance.onend = resolve
    utterance.onerror = () => reject(new Error('发音失败'))
    window.speechSynthesis.speak(utterance)
  })
}

async function playWord(word) {
  if (word?.audioUrl) {
    try {
      await playAudio(word.audioUrl)
      return
    } catch {
      // A stale or blocked custom audio URL should not remove the TTS fallback.
    }
  }

  // Youdao Dictionary provides concise dictionary pronunciation for words.
  // type=2 is the American-English voice used by this learning module.
  try {
    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word?.spelling || '')}&type=2`
    await playAudio(url)
    return
  } catch {
    // Keep the device voice as a last-resort fallback when Youdao is blocked.
  }

  await browserSpeak(word?.spelling || '')
}

function playAudio(url) {
  return new Promise((resolve, reject) => {
    const audio = new Audio(url)
    audio.preload = 'auto'
    audio.onended = resolve
    audio.onerror = () => reject(new Error('音频加载失败'))
    audio.play().catch(reject)
  })
}

export default function WordSpeaker({ word, compact = false }) {
  const [playing, setPlaying] = useState(false)

  const speak = async (event) => {
    event?.stopPropagation?.()
    if (playing || !word?.spelling) return
    setPlaying(true)
    try {
      await playWord(word)
    } catch (error) {
      alert(error?.message || '发音失败，请稍后再试')
    } finally {
      setPlaying(false)
    }
  }

  return (
    <button
      type="button"
      className={`word-speaker${compact ? ' compact' : ''}${playing ? ' playing' : ''}`}
      onClick={speak}
      aria-label={`朗读 ${word?.spelling || '单词'}`}
      title="网易有道词典发音"
      disabled={playing}
    >
      {playing ? '•••' : '🔊'}
    </button>
  )
}
