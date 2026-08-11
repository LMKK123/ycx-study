import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  KP_DAYS,
  KP_TARGET,
  getKnowledgePoints,
  addKnowledgePoint,
  adjustReview,
  deleteKnowledgePoint,
  updateKnowledgeMedia,
  updateKnowledgeDetails
} from '../store/knowledge'
import { uploadMediaFiles } from '../store/tasks'
import { fromKey, prettyDate, toStudyKey } from '../utils/date'
import MediaThumb from './MediaThumb'

// Knowledge-point tracker: each weak point is a card with a 7-dot row.
// Reviews never enter the daily task list — the card just marks the next
// review date (or how many days overdue) and lets the user add/remove one
// review directly with the +/- buttons.
export default function KnowledgePoints() {
  const [points, setPoints] = useState([])
  const [loading, setLoading] = useState(true)
  const [title, setTitle] = useState('')
  const [firstDay, setFirstDay] = useState(1)
  const [startDate, setStartDate] = useState(() => toStudyKey())
  const [newMedia, setNewMedia] = useState([])
  const [uploading, setUploading] = useState(false)
  const [uploadTarget, setUploadTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [detailTarget, setDetailTarget] = useState(null)
  const [draftText, setDraftText] = useState('')
  const [draftMedia, setDraftMedia] = useState([])
  const [savingDetail, setSavingDetail] = useState(false)
  const fileRef = useRef(null)

  const load = () =>
    getKnowledgePoints()
      .then(setPoints)
      .catch((e) => alert('读取失败：' + (e?.message || e)))
      .finally(() => setLoading(false))

  useEffect(() => { load() }, [])

  const onAdd = async () => {
    if (!title.trim() || busy || uploading) return
    setBusy(true)
    try {
      await addKnowledgePoint(title, firstDay, startDate, newMedia)
      setTitle('')
      setNewMedia([])
      await load()
    } catch (e) {
      alert('添加失败：' + (e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  const pickFiles = (target) => {
    if (uploading) return
    setUploadTarget(target)
    fileRef.current?.click()
  }

  // target 'new' attaches to the add-form draft, 'detail' to the open
  // review-detail editor; anything else is an existing card's id.
  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploading(true)
    try {
      const uploaded = await uploadMediaFiles(`kp-${Date.now()}`, files)
      if (uploadTarget === 'new') {
        setNewMedia((list) => [...list, ...uploaded])
      } else if (uploadTarget === 'detail') {
        setDraftMedia((list) => [...list, ...uploaded])
      } else {
        const p = points.find((it) => it.id === uploadTarget)
        if (p) {
          await updateKnowledgeMedia(p.id, [...(p.media || []), ...uploaded])
          await load()
        }
      }
    } catch (err) {
      alert('上传失败：' + (err?.message || err))
    } finally {
      setUploading(false)
      setUploadTarget('')
      e.target.value = ''
    }
  }

  const openDetail = (p, d) => {
    const entry = p.details?.[d] || {}
    setDraftText(entry.text || '')
    setDraftMedia(Array.isArray(entry.media) ? entry.media : [])
    setDetailTarget({ id: p.id, d })
  }

  const closeDetail = () => {
    if (uploading || savingDetail) return
    setDetailTarget(null)
  }

  const saveDetail = async () => {
    if (!detailTarget || savingDetail) return
    const p = points.find((it) => it.id === detailTarget.id)
    if (!p) return
    setSavingDetail(true)
    try {
      const details = { ...(p.details || {}) }
      const text = draftText.trim()
      // Emptying both fields clears this review's record.
      if (!text && draftMedia.length === 0) {
        delete details[detailTarget.d]
      } else {
        details[detailTarget.d] = { text, media: draftMedia }
      }
      await updateKnowledgeDetails(p.id, details)
      setDetailTarget(null)
      await load()
    } catch (e) {
      alert('保存失败：' + (e?.message || e))
    } finally {
      setSavingDetail(false)
    }
  }

  const onDeleteMedia = async (p, idx) => {
    try {
      await updateKnowledgeMedia(p.id, (p.media || []).filter((_, i) => i !== idx))
      await load()
    } catch (e) {
      alert('删除失败：' + (e?.message || e))
    }
  }

  const onDelete = async (p) => {
    if (!confirm(`删除「${p.title}」？`)) return
    try {
      await deleteKnowledgePoint(p.id)
      setPoints((list) => list.filter((it) => it.id !== p.id))
    } catch (e) {
      alert('删除失败：' + (e?.message || e))
    }
  }

  const onAdjust = async (p, delta) => {
    if (busyId) return
    setBusyId(p.id)
    try {
      await adjustReview(p.id, delta)
      await load()
    } catch (e) {
      alert('操作失败：' + (e?.message || e))
    } finally {
      setBusyId('')
    }
  }

  const active = points.filter((p) => !p.full)
  const done = points.filter((p) => p.full)
  const detailPoint = detailTarget ? points.find((it) => it.id === detailTarget.id) : null

  const renderCard = (p) => {
    const busyNow = busyId === p.id
    return (
      <div className={`kp-card${p.full ? ' kp-done' : ''}`} key={p.id}>
        <div className="kp-head">
          <div className="kp-title">{p.title}</div>
          <button className="kp-del" onClick={() => onDelete(p)}>✕</button>
        </div>
        {(p.media || []).length > 0 && (
          <div className="kp-media">
            <MediaThumb
              media={p.media}
              size={56}
              editable
              onAdd={() => pickFiles(p.id)}
              onDelete={(i) => onDeleteMedia(p, i)}
            />
          </div>
        )}
        <div className="kp-body">
          <div className="kp-dots">
            {KP_DAYS.map((d) => {
              const s = p.days[d]
              const on = !!(s && s.completed)
              const entry = p.details?.[d]
              const hasDetail = !!(entry && (entry.text || (entry.media || []).length))
              return (
                <span
                  key={d}
                  className={`kp-dot${on ? ' on' : ''}${hasDetail ? ' has-detail' : ''}`}
                  title={s ? `第${d}天 · ${s.date}` : `第${d}天`}
                  onClick={on ? () => openDetail(p, d) : undefined}
                />
              )
            })}
          </div>
          <div className="kp-side">
            {p.full ? (
              <span className="kp-full-badge">熟练啦 🎉</span>
            ) : p.overdue > 0 ? (
              <span className="kp-next overdue">逾期 {p.overdue} 天</span>
            ) : (
              <span className="kp-next">下次 {prettyDate(fromKey(p.nextDate))}</span>
            )}
            <div className="kp-adjust">
              <button
                className="kp-step"
                disabled={busyNow || p.reviewCount <= 0}
                onClick={() => onAdjust(p, -1)}
              >−</button>
              <button
                className="kp-step"
                disabled={busyNow || p.full}
                onClick={() => onAdjust(p, 1)}
              >＋</button>
            </div>
          </div>
        </div>
        <div className="kp-sub">
          已复习 {p.reviewCount}/{KP_TARGET} 次 · 间隔从第 {p.firstDay} 天开始
        </div>
      </div>
    )
  }

  return (
    <div className="kp-wrap">
      <div className="kp-add">
        <input
          className="kp-add-input"
          placeholder="记下不熟的知识点，比如：勾股定理"
          value={title}
          maxLength={40}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onAdd() }}
        />
        <button className="kp-add-btn" disabled={busy || uploading || !title.trim()} onClick={onAdd}>
          添加
        </button>
      </div>
      <div className="kp-add-media">
        <MediaThumb
          media={newMedia}
          size={52}
          editable
          onAdd={() => pickFiles('new')}
          onDelete={(i) => setNewMedia((list) => list.filter((_, idx) => idx !== i))}
        />
        {uploading && <span className="gallery-busy">上传中…</span>}
      </div>
      <div className="kp-day-row">
        <span className="kp-day-label">起算日</span>
        <input
          type="date"
          className="date-input kp-date-input"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value || toStudyKey())}
        />
      </div>
      <div className="kp-day-row">
        <span className="kp-day-label">第一次复习</span>
        <div className="kp-day-options">
          {KP_DAYS.map((d) => (
            <button
              key={d}
              className={`kp-day-option${firstDay === d ? ' on' : ''}`}
              onClick={() => setFirstDay(d)}
            >
              第{d}天
            </button>
          ))}
        </div>
      </div>
      <div className="field-help">
        第 1 天从「起算日」算起，选「第 {firstDay} 天」就在起算日 + {firstDay - 1} 天复习。之后按记忆曲线排满 7 次，不进每日任务，复习完直接点「＋」记一次。
      </div>

      {loading ? (
        <div className="empty-state"><div className="empty-emoji">⏳</div><p>加载中…</p></div>
      ) : points.length === 0 ? (
        <div className="empty-state">
          <div className="empty-emoji">📌</div>
          <p>还没有记录知识点</p>
          <span>把不熟的知识点记下来，按记忆曲线安排复习～</span>
        </div>
      ) : (
        <>
          {active.map(renderCard)}
          {done.length > 0 && (
            <>
              <div className="kp-done-title">✅ 已熟练（{done.length}）</div>
              {done.map(renderCard)}
            </>
          )}
        </>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        style={{ display: 'none' }}
        onChange={handleFiles}
      />

      {detailPoint && detailTarget && createPortal(
        <div className="detail-mask" onClick={closeDetail}>
          <div className="detail-box" onClick={(e) => e.stopPropagation()}>
            <div className="detail-title">
              {detailPoint.title} · 第{detailTarget.d}天复习
            </div>
            <div className="detail-date">
              {prettyDate(fromKey(detailPoint.days[detailTarget.d]?.date || toStudyKey()))}
            </div>
            <textarea
              className="detail-text"
              value={draftText}
              placeholder="这次复习的情况、心得或补充说明…"
              onChange={(e) => setDraftText(e.target.value)}
            />
            <label className="field-label">图片</label>
            <div className="detail-media">
              <MediaThumb
                media={draftMedia}
                size={56}
                editable
                onAdd={() => pickFiles('detail')}
                onDelete={(i) => setDraftMedia((list) => list.filter((_, idx) => idx !== i))}
              />
              {uploading && <span className="gallery-busy">上传中…</span>}
            </div>
            <div className="detail-actions">
              <button className="mini-btn" onClick={closeDetail}>取消</button>
              <button
                className="mini-btn save"
                onClick={saveDetail}
                disabled={savingDetail || uploading}
              >
                {savingDetail ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
