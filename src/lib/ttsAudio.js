const PREPARE_CONCURRENCY = 3
const RETRY_DELAY_MS = 600

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function prepareOne(spelling) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch('/api/tts/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: spelling })
      })
      if (response.ok) return await response.json()
      if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
        await delay(RETRY_DELAY_MS)
        continue
      }
    } catch {
      if (attempt === 0) {
        await delay(RETRY_DELAY_MS)
        continue
      }
    }
    throw new Error(`“${spelling}”发音生成失败`)
  }
}

export async function prepareWordAudio(words, onProgress = () => {}) {
  const spellings = [...new Set((words || [])
    .map((word) => String(word || '').trim())
    .filter(Boolean))]
  const result = { total: spellings.length, completed: 0, created: 0, cached: 0, failed: 0 }
  if (!spellings.length) return result

  let cursor = 0
  const worker = async () => {
    while (cursor < spellings.length) {
      const index = cursor
      cursor += 1
      try {
        const response = await prepareOne(spellings[index])
        if (response.status === 'cached') result.cached += 1
        else result.created += 1
      } catch {
        result.failed += 1
      } finally {
        result.completed += 1
        onProgress({ ...result })
      }
    }
  }

  await Promise.all(Array.from(
    { length: Math.min(PREPARE_CONCURRENCY, spellings.length) },
    () => worker()
  ))
  return result
}
