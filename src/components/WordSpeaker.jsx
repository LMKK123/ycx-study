import { useState } from 'react'

const AUDIO_START_TIMEOUT_MS = 8000
const AUDIO_STALL_TIMEOUT_MS = 5000

async function browserSpeak(text) {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
    throw new Error('当前浏览器不支持语音朗读')
  }

  if (!window.speechSynthesis.getVoices().length) {
    await new Promise((resolve) => {
      const timeout = window.setTimeout(resolve, 600)
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        window.clearTimeout(timeout)
        resolve()
      }, { once: true })
    })
  }

  return new Promise((resolve, reject) => {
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
  const spelling = word?.spelling || ''

  // Use the signed Youdao Zhiyun TTS endpoint hosted on the same site first.
  try {
    await playAudio(`/api/tts?q=${encodeURIComponent(spelling)}`)
    return
  } catch {
    // A custom recording remains available when the official TTS service fails.
  }

  if (word?.audioUrl) {
    try {
      await playAudio(word.audioUrl)
      return
    } catch {
      // A stale or blocked custom audio URL should not remove the device fallback.
    }
  }

  await browserSpeak(spelling)
}

function playAudio(url) {
  return new Promise((resolve, reject) => {
    const audio = new Audio(url)
    let settled = false
    let startTimer
    let stallTimer

    const clearTimers = () => {
      window.clearTimeout(startTimer)
      window.clearTimeout(stallTimer)
    }
    const cleanup = () => {
      clearTimers()
      audio.onplaying = null
      audio.onwaiting = null
      audio.onstalled = null
      audio.onended = null
      audio.onerror = null
      audio.onabort = null
    }
    const succeed = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve()
    }
    const fail = (message) => {
      if (settled) return
      settled = true
      cleanup()
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      reject(new Error(message))
    }
    const watchForStall = () => {
      window.clearTimeout(stallTimer)
      stallTimer = window.setTimeout(() => fail('发音加载超时'), AUDIO_STALL_TIMEOUT_MS)
    }

    audio.preload = 'auto'
    audio.onplaying = clearTimers
    audio.onwaiting = watchForStall
    audio.onstalled = watchForStall
    audio.onended = succeed
    audio.onerror = () => fail('音频加载失败')
    audio.onabort = () => fail('音频加载已中断')
    startTimer = window.setTimeout(() => fail('发音加载超时'), AUDIO_START_TIMEOUT_MS)
    audio.play().catch((error) => fail(error?.name === 'NotAllowedError' ? '浏览器已阻止音频播放' : '音频播放失败'))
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
      title="有道智云正式 TTS 发音"
      disabled={playing}
    >
      {playing ? '•••' : '🔊'}
    </button>
  )
}
