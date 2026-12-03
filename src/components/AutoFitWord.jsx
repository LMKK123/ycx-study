import { useLayoutEffect, useRef } from 'react'

// Measure the actual font and available space, including the adjacent speaker.
export default function AutoFitWord({ as: Element = 'h1', children, className = '' }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const element = ref.current
    const fit = () => {
      element.style.fontSize = ''
      const available = element.clientWidth
      const needed = element.firstElementChild.getBoundingClientRect().width
      if (available > 0 && needed > available) {
        const base = parseFloat(getComputedStyle(element).fontSize)
        element.style.fontSize = `${Math.floor(base * available / needed * 100) / 100}px`
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element.parentElement)
    let active = true
    document.fonts?.ready.then(() => { if (active) fit() })
    return () => { active = false; observer.disconnect() }
  }, [children])
  return <Element ref={ref} className={`word-fit-text ${className}`}><span>{children}</span></Element>
}
