import { useState } from 'react'
import { createPortal } from 'react-dom'

// Renders thumbnails for a media list [{url, type}]; tap to view fullscreen
// with prev/next navigation. Shows at most `max` thumbs plus a +N badge.
export default function MediaThumb({ media = [], size = 44, max = 3, editable = false, showAdd = editable, onAdd, onDelete }) {
  const [viewIdx, setViewIdx] = useState(-1)

  if (!media.length && !editable) {
    return <div className="thumb-empty" style={{ width: size, height: size }} />
  }

  // Editable galleries show every item (each removable); read-only views cap at `max`.
  const shown = editable ? media : media.slice(0, max)
  const extra = editable ? 0 : media.length - shown.length
  const cur = viewIdx >= 0 ? media[viewIdx] : null

  const step = (d) => {
    setViewIdx((i) => (i + d + media.length) % media.length)
  }

  return (
    <>
      <div className="thumb-strip">
        {shown.map((m, i) => (
          <div
            key={i}
            className="thumb-box"
            style={{ width: size, height: size }}
            onClick={(e) => { e.stopPropagation(); setViewIdx(i) }}
          >
            {m.type === 'video' ? <video src={m.url} muted preload="metadata" /> : <img src={m.url} alt="打卡" />}
            {m.type === 'video' && <span className="thumb-play">▶</span>}
            {extra > 0 && i === shown.length - 1 && (
              <span className="thumb-more">+{extra}</span>
            )}
            {editable && (
              <button
                className="thumb-del"
                onClick={(e) => { e.stopPropagation(); onDelete?.(i) }}
              >×</button>
            )}
          </div>
        ))}
        {editable && showAdd && (
          <button
            className="thumb-add"
            style={{ width: size, height: size }}
            onClick={(e) => { e.stopPropagation(); onAdd?.() }}
          >＋</button>
        )}
      </div>

      {cur && createPortal(
        <div className="viewer" onClick={() => setViewIdx(-1)}>
          <div className="viewer-body" onClick={(e) => e.stopPropagation()}>
            {cur.type === 'video' ? (
              <video key={cur.url} src={cur.url} controls autoPlay />
            ) : (
              <img key={cur.url} src={cur.url} alt="打卡" />
            )}
            {media.length > 1 && (
              <div className="viewer-nav">
                <button className="mini-btn" onClick={() => step(-1)}>‹ 上一个</button>
                <span className="viewer-count">{viewIdx + 1}/{media.length}</span>
                <button className="mini-btn" onClick={() => step(1)}>下一个 ›</button>
              </div>
            )}
            <button className="viewer-close" onClick={() => setViewIdx(-1)}>关闭</button>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
