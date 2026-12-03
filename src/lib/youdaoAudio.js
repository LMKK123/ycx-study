let player = null
const cancelled = () => new DOMException('Cancelled', 'AbortError')
const unavailable = () => new Error('暂无朗读音频')
const mustStop = (error, signal) => {
  if (signal.aborted) throw cancelled()
  if (error.name === 'NotAllowedError') throw error
}

// One dictionary player and URL resolver for words, IPA mappings and exercises.
function playClip(text, lang, signal) {
  if (signal.aborted) return Promise.reject(cancelled())
  return new Promise((resolve, reject) => {
    const audio = player ||= new Audio()
    let settled = false, timer, hardTimer
    const done = error => {
      if (settled) return
      settled = true; clearTimeout(timer); clearTimeout(hardTimer)
      signal.removeEventListener('abort', abort)
      audio.onended = audio.onerror = audio.onplaying = audio.onwaiting = audio.onstalled = null
      // Leave a completed decoder intact between clips (Windows media pipeline).
      if (error) { audio.pause(); audio.removeAttribute('src'); audio.load() }
      error ? reject(error) : resolve()
    }
    const abort = () => done(cancelled())
    signal.addEventListener('abort', abort, { once: true })
    timer = setTimeout(() => done(unavailable()), 5000)
    hardTimer = setTimeout(() => done(unavailable()), 120000)
    audio.onended = () => done()
    audio.onerror = () => done(unavailable())
    // Replacing src emits abort for the previous resource; only the signal
    // represents an explicit stop, so do not treat media abort as clip failure.
    audio.onplaying = () => clearTimeout(timer)
    audio.onwaiting = audio.onstalled = () => {
      clearTimeout(timer); timer = setTimeout(() => done(unavailable()), 5000)
    }
    audio.src = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=2${lang === 'zh-CN' ? '&le=zh' : ''}`
    try { audio.play().catch(done) } catch (error) { done(error) }
  })
}

function betweenClips(signal) {
  if (signal.aborted) return Promise.reject(cancelled())
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(cancelled()) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, 120)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function playYoudaoSegment(segment, signal) {
  const text = String(segment.word || segment.spokenText || segment.text || '').trim()
  const lang = segment.word ? 'en-US' : segment.lang || (/\p{Script=Han}/u.test(text) ? 'zh-CN' : 'en-US')
  if (!text) throw unavailable()
  try {
    await playClip(text, lang, signal)
    return { mode: 'whole', clips: [text] }
  } catch (error) { mustStop(error, signal) }

  const words = globalThis.Intl?.Segmenter
    ? [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)].filter(unit => unit.isWordLike).map(unit => unit.segment)
    : text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*|\p{Script=Han}|\p{N}+/gu) || []
  if (!words.length) throw unavailable()
  const clips = []
  let characters = false
  for (const word of words) {
    const wordLang = /\p{Script=Han}/u.test(word) ? 'zh-CN' : 'en-US'
    try {
      // Do not retry exactly the same failed whole-text request.
      if (word === text && wordLang === lang) throw unavailable()
      await betweenClips(signal)
      await playClip(word, wordLang, signal)
      clips.push(word)
    } catch (error) {
      mustStop(error, signal)
      if (!/^\p{Script=Han}{2,}$/u.test(word)) throw unavailable()
      characters = true
      for (const character of word) {
        await betweenClips(signal)
        try { await playClip(character, 'zh-CN', signal); clips.push(character) }
        catch (characterError) { mustStop(characterError, signal); throw unavailable() }
      }
    }
  }
  return { mode: characters ? 'characters' : 'words', clips }
}
