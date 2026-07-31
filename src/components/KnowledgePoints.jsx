import { useEffect, useState } from 'react'
import {
  KP_DAYS,
  KP_TARGET,
  getKnowledgePoints,
  addKnowledgePoint,
  deleteKnowledgePoint
} from '../store/knowledge'
import { fromKey, prettyDate } from '../utils/date'

// Knowledge-point tracker: each weak point is a horizontal card with a 7-dot
// row. Dots light up automatically when the scheduled review task (day
// 1/2/4/7/15/30/60) is checked off in the daily task list.
export default function KnowledgePoints() {
  const [points, setPoints] = useState([])
  const [loading, setLoading] = useState(true)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () =>
    getKnowledgePoints()
      .then(setPoints)
      .catch((e) => alert('读取失败：' + (e?.message || e)))
      .finally(() => setLoading(false))

  useEffect(() => { load() }, [])

  const onAdd = async () => {
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      await addKnowledgePoint(title)
      setTitle('')
      await load()
    } catch (e) {
      alert('添加失败：' + (e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  const onDelete = async (p) => {
    if (!confirm(`删除「${p.title}」？它的复习任务也会一起删除`)) return
    try {
      await deleteKnowledgePoint(p.id)
      setPoints((list) => list.filter((it) => it.id !== p.id))
    } catch (e) {
      alert('删除失败：' + (e?.message || e))
    }
  }

  const active = points.filter((p) => p.reviewCount < KP_TARGET)
  const done = points.filter((p) => p.reviewCount >= KP_TARGET)

  const renderCard = (p) => {
    const full = p.reviewCount >= KP_TARGET
    return (
      <div className={`kp-card${full ? ' kp-done' : ''}`} key={p.id}>
        <div className="kp-head">
          <div className="kp-title">{p.title}</div>
          <button className="kp-del" onClick={() => onDelete(p)}>✕</button>
        </div>
        <div className="kp-body">
          <div className="kp-dots">
            {KP_DAYS.map((d) => {
              const s = p.days[d]
              const on = !!(s && s.completed)
              return (
                <span
                  key={d}
                  className={`kp-dot${on ? ' on' : ''}`}
                  title={s ? `第${d}天 · ${s.date}` : `第${d}天`}
                />
              )
            })}
          </div>
          {full ? (
            <span className="kp-full-badge">熟练啦 🎉</span>
          ) : p.nextDate ? (
            <span className="kp-next">下次 {prettyDate(fromKey(p.nextDate))}</span>
          ) : null}
        </div>
        <div className="kp-sub">已复习 {p.reviewCount}/{KP_TARGET} 次 · 在任务列表完成复习任务即可点亮</div>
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
        <button className="kp-add-btn" disabled={busy || !title.trim()} onClick={onAdd}>
          添加
        </button>
      </div>
      <div className="field-help">
        添加后会按记忆曲线（第 1/2/4/7/15/30/60 天）自动排 7 次复习任务，从今天开始。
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
    </div>
  )
}
