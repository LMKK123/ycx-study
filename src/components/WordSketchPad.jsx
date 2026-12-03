import { useEffect, useRef, useState } from 'react'
import { playWord } from './WordSpeaker'
import { exportCompressedSketch } from '../store/wordSketchOutbox'

// 固定黑色 4px 笔刷：简化动作、加快绘制，也让压缩后的画作只有几 KB。
const BRUSH_COLOR = '#111827'
const BRUSH_SIZE = 4
const CANVAS_SIZE = 280

// 手绘画板：上方英文 + 音标 + 朗读，中间画板，下方中文意思。
// 在每轮（前 5 个 / 后 6 个词）答题前，对本轮缺图的词依次展示。
export default function WordSketchPad({ word, progressText = '', onComplete }) {
  const canvasRef = useRef(null)
  const [isDrawing, setIsDrawing] = useState(false)
  const [history, setHistory] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = CANVAS_SIZE * dpr
    canvas.height = CANVAS_SIZE * dpr
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
    ctx.strokeStyle = BRUSH_COLOR
    ctx.lineWidth = BRUSH_SIZE
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    setHistory([])
    setError('')
    if (word?.spelling) void playWord(word).catch(() => {})
  }, [word?.id])

  const getPoint = event => {
    const rect = canvasRef.current.getBoundingClientRect()
    return { x: ((event.clientX - rect.left) / rect.width) * CANVAS_SIZE, y: ((event.clientY - rect.top) / rect.height) * CANVAS_SIZE }
  }
  const handlePointerDown = event => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    event.preventDefault()
    canvas.setPointerCapture(event.pointerId)
    setHistory(previous => [...previous, canvas.toDataURL('image/png')])
    const point = getPoint(event)
    ctx.beginPath()
    ctx.moveTo(point.x, point.y)
    // 轻点也能留下一个圆点
    ctx.lineTo(point.x + 0.1, point.y + 0.1)
    ctx.stroke()
    setIsDrawing(true)
  }
  const handlePointerMove = event => {
    if (!isDrawing) return
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    const point = getPoint(event)
    ctx.lineTo(point.x, point.y)
    ctx.stroke()
  }
  const handlePointerUp = () => setIsDrawing(false)

  const handleUndo = () => {
    if (!history.length || !canvasRef.current) return
    const last = history[history.length - 1]
    setHistory(previous => previous.slice(0, -1))
    const image = new Image()
    image.onload = () => {
      const ctx = canvasRef.current.getContext('2d')
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
      ctx.drawImage(image, 0, 0, CANVAS_SIZE, CANVAS_SIZE)
    }
    image.src = last
  }
  const handleClear = () => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
    setHistory([])
  }
  const handleConfirm = async () => {
    if (!canvasRef.current || !history.length) return
    try { await onComplete?.(exportCompressedSketch(canvasRef.current)) } catch (err) { setError(err?.message || '画作保存失败，请重试。') }
  }

  return (
    <div className="word-sketch-pad">
      {progressText && <p className="word-sketch-progress">先给本轮的词画个专属记忆小图 · {progressText}</p>}
      <div className="word-sketch-heading">
        <h2>{word?.spelling}</h2>
        {word?.phonetic && <small>{word.phonetic}</small>}
        <button type="button" className="word-speaker" onClick={() => playWord(word).catch(() => {})} aria-label={`朗读 ${word?.spelling || '单词'}`}>🔊</button>
      </div>
      <canvas
        ref={canvasRef}
        className="word-sketch-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-label={`为 ${word?.spelling || '单词'} 画画`}
      />
      <p className="word-sketch-meaning">{word?.chinese}</p>
      <div className="word-sketch-actions">
        <button type="button" onClick={handleUndo} disabled={!history.length}>撤销</button>
        <button type="button" onClick={handleClear} disabled={!history.length}>清空</button>
        <button type="button" className="primary-btn" onClick={handleConfirm} disabled={!history.length}>画好了，下一词</button>
      </div>
      {error && <p className="word-sketch-error" role="alert">{error}</p>}
    </div>
  )
}
