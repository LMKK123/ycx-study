// Observe the microphone without connecting it to the speakers.
export function observeRecordingLevel(stream, onLevel) {
  const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!AudioContext) return () => {}
  let context, source, frame, closed = false
  try {
    context = new AudioContext()
    source = context.createMediaStreamSource(stream)
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    source.connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    let smoothed = 0
    const update = () => {
      if (closed) return
      analyser.getFloatTimeDomainData(samples)
      const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)
      smoothed = smoothed * .65 + Math.min(1, rms * 7) * .35
      onLevel(smoothed)
      frame = requestAnimationFrame(update)
    }
    context.resume().catch(() => {})
    update()
  } catch { /* Recording still works when a volume analyser is unavailable. */ }
  return () => {
    closed = true
    cancelAnimationFrame(frame)
    source?.disconnect()
    if (context && context.state !== 'closed') context.close().catch(() => {})
  }
}
