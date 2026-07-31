import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { uploadMedia, updateTask } from '../store/tasks'

export default function TaskItem({ task, onChange }) {
  const [showViewer, setShowViewer] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  const handlePick = () => {
    if (!busy) fileRef.current?.click()
  }

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true)
    try {
      const { url, type } = await uploadMedia(task.id, file)
      await updateTask(task.id, { completed: true, mediaUrl: url, mediaType: type })
      await onChange()
    } catch (err) {
      alert('上传失败：' + (err?.message || err))
    } finally {
      setBusy(false)
      e.target.value = ''
    }
  }

  const handleUndo = async (e) => {
    e.stopPropagation()
    setBusy(true)
    try {
      await updateTask(task.id, { completed: false, mediaUrl: null, mediaType: null })
      await onChange()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`task-card ${task.completed ? 'done' : ''}`}>
      <div className="task-main" onClick={task.completed ? () => setShowViewer(true) : handlePick}>
        <div className={`check ${task.completed ? 'checked' : ''}`}>
          {task.completed ? '✓' : ''}
        </div>
        <div className="task-text">
          <div className="task-title">
            {task.isReview && (
              <span className={`review-tag${task.kpId ? ' kp' : ''}`}>
                {task.kpId ? '📌知识点' : '复习'}·第{task.memoryDay}天
              </span>
            )}
            {task.title}
          </div>
          {task.note && <div className="task-note">{task.note}</div>}
          {!task.completed && (
            <div className="task-hint">{busy ? '上传中…' : '点击上传图片 / 视频打卡 📸'}</div>
          )}
        </div>
        {task.completed && task.mediaUrl && (
          <div className="task-thumb">
            {task.mediaType === 'video' ? (
              <video src={task.mediaUrl} muted />
            ) : (
              <img src={task.mediaUrl} alt="打卡" />
            )}
          </div>
        )}
      </div>

      {task.completed && (
        <div className="task-actions">
          <button className="mini-btn" onClick={handleUndo}>重新上传</button>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        style={{ display: 'none' }}
        onChange={handleFile}
      />

      {showViewer && task.mediaUrl && createPortal(
        <div className="viewer" onClick={() => setShowViewer(false)}>
          <div className="viewer-body" onClick={(e) => e.stopPropagation()}>
            {task.mediaType === 'video' ? (
              <video src={task.mediaUrl} controls autoPlay />
            ) : (
              <img src={task.mediaUrl} alt="打卡" />
            )}
            <button className="viewer-close" onClick={() => setShowViewer(false)}>关闭</button>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
