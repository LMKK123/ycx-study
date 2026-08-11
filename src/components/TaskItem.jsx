import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { uploadMediaFiles, updateTask } from '../store/tasks'
import MediaThumb from './MediaThumb'

export default function TaskItem({ task, onChange }) {
  const [busy, setBusy] = useState(false)
  const [completed, setCompleted] = useState(task.completed)
  const [pendingDelete, setPendingDelete] = useState(-1)
  const fileRef = useRef(null)

  useEffect(() => { setCompleted(task.completed) }, [task.completed])

  const openPicker = () => {
    if (!busy) fileRef.current?.click()
  }

  const toggleComplete = async () => {
    if (busy) return
    const previous = completed
    const next = !completed
    setCompleted(next)
    setBusy(true)
    try {
      await updateTask(task.id, { completed: next })
      await onChange()
    } catch (err) {
      setCompleted(previous)
      alert('操作失败：' + (err?.message || err))
    } finally {
      setBusy(false)
    }
  }

  // Handles both the first upload and "add more": newly picked files are
  // appended to whatever media the task already has.
  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    const previousCompleted = completed
    setCompleted(true)
    setBusy(true)
    try {
      const uploaded = await uploadMediaFiles(task.id, files)
      const media = [...(task.media || []), ...uploaded]
      await updateTask(task.id, { completed: true, media })
      await onChange()
    } catch (err) {
      setCompleted(previousCompleted)
      alert('上传失败：' + (err?.message || err))
    } finally {
      setBusy(false)
      e.target.value = ''
    }
  }

  const confirmDelete = async () => {
    const idx = pendingDelete
    setPendingDelete(-1)
    if (idx < 0) return
    setBusy(true)
    try {
      const media = (task.media || []).filter((_, i) => i !== idx)
      // Completion and photo proof are independent: removing the last image
      // must not undo a task that was checked manually.
      await updateTask(task.id, { media: media.length ? media : null })
      await onChange()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`task-card ${completed ? 'done' : ''}`}>
      <div className="task-main">
        <button
          type="button"
          className={`check ${completed ? 'checked' : ''}`}
          onClick={toggleComplete}
          disabled={busy}
          aria-label={completed ? `取消完成 ${task.title}` : `完成 ${task.title}`}
        >
          {completed ? '✓' : ''}
        </button>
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
          {!completed && <div className="task-hint">点击左侧圆圈完成，右侧加号上传附件</div>}
        </div>
        <button
          type="button"
          className="task-upload-add"
          onClick={openPicker}
          disabled={busy}
          aria-label={`为 ${task.title} 上传图片或视频`}
          title="上传图片或视频"
        >＋</button>
      </div>

      {(task.media || []).length > 0 && (
        <div className="task-gallery">
          <MediaThumb
            media={task.media || []}
            size={64}
            editable
            showAdd={false}
            onDelete={(i) => setPendingDelete(i)}
          />
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        style={{ display: 'none' }}
        onChange={handleFiles}
      />

      {pendingDelete >= 0 && createPortal(
        <div className="confirm-mask" onClick={() => setPendingDelete(-1)}>
          <div className="confirm-box" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-title">删除这张打卡？</div>
            <div className="confirm-text">删除后无法恢复哦～</div>
            <div className="confirm-actions">
              <button className="mini-btn" onClick={() => setPendingDelete(-1)}>取消</button>
              <button className="mini-btn danger" onClick={confirmDelete}>删除</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
