import { useState } from 'react'
import { createPortal } from 'react-dom'

// Renders a media thumbnail from a public URL; tap to view fullscreen.
export default function MediaThumb({ url, mediaType, size = 44 }) {
  const [show, setShow] = useState(false)

  if (!url) {
    return <div className="thumb-empty" style={{ width: size, height: size }} />
  }

  return (
    <>
      <div
        className="thumb-box"
        style={{ width: size, height: size }}
        onClick={() => setShow(true)}
      >
        {mediaType === 'video' ? <video src={url} muted /> : <img src={url} alt="打卡" />}
        {mediaType === 'video' && <span className="thumb-play">▶</span>}
      </div>

      {show && createPortal(
        <div className="viewer" onClick={() => setShow(false)}>
          <div className="viewer-body" onClick={(e) => e.stopPropagation()}>
            {mediaType === 'video' ? (
              <video src={url} controls autoPlay />
            ) : (
              <img src={url} alt="打卡" />
            )}
            <button className="viewer-close" onClick={() => setShow(false)}>关闭</button>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
