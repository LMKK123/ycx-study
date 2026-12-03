// Decode MediaRecorder's container, mix to mono and resample before serializing
// signed little-endian PCM. ISE accepts raw 16 kHz / 16-bit / mono samples.
export async function recordingToPcm(blob) {
  const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!AudioContext) throw new Error('当前浏览器不能转换录音格式，请更换浏览器')
  const context = new AudioContext()
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer())
    if (!buffer.length || !Number.isFinite(buffer.duration) || buffer.duration > 61) throw new Error('录音时长无效，请重试')
    const offline = new OfflineAudioContext(1, Math.min(960000, Math.ceil(buffer.duration * 16000)), 16000)
    const source = offline.createBufferSource(); source.buffer = buffer
    source.connect(offline.destination); source.start()
    const rendered = await offline.startRendering(), samples = rendered.getChannelData(0)
    const bytes = new Uint8Array(samples.length * 2), view = new DataView(bytes.buffer)
    let energy = 0
    samples.forEach((sample, index) => {
      energy += sample * sample
      const value = Math.max(-1, Math.min(1, sample))
      view.setInt16(index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
    })
    if (Math.sqrt(energy / samples.length) < .001) throw new Error('没有检测到声音，请靠近麦克风重试')
    let binary = ''
    for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
    return { audio: btoa(binary), duration: samples.length / 16000, sampleRate: 16000 }
  } finally { await context.close() }
}
