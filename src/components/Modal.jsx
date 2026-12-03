import { useEffect, useRef } from 'react'
export default function Modal({ children, label, onClose, locked = false, className = '' }) {
  const ref = useRef(null)
  const overlayRef = useRef(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const resize = () => {
      overlayRef.current.style.top = `${viewport.offsetTop}px`
      overlayRef.current.style.height = `${viewport.height}px`
      overlayRef.current.style.bottom = 'auto'
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [])
  const closeRef = useRef(onClose)
  const lockedRef = useRef(locked)
  closeRef.current = onClose
  lockedRef.current = locked
  useEffect(() => {
    const before = document.activeElement
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    const key = e => {
      if (e.key === 'Escape' && !lockedRef.current) closeRef.current()
      if (e.key === 'Tab') {
        const nodes = [...ref.current.querySelectorAll('button:not(:disabled),input,select,textarea,[tabindex="0"]')].filter(el => el.offsetParent !== null)
        if (!nodes.length) { e.preventDefault(); return }
        if (e.shiftKey && (document.activeElement === nodes[0] || document.activeElement === ref.current)) { e.preventDefault(); nodes.at(-1).focus() }
        else if (!e.shiftKey && (document.activeElement === nodes.at(-1) || document.activeElement === ref.current)) { e.preventDefault(); nodes[0].focus() }
      }
    }
    document.addEventListener('keydown', key)
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', key); before?.focus() }
  }, [])
  return <div className={`collection-overlay ${className}`} ref={overlayRef} onMouseDown={e => { if (e.target === e.currentTarget && !locked) onClose() }}><section className="collection-modal" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}>{children}</section></div>
}
