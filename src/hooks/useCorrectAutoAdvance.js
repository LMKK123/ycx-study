import { useCallback, useEffect, useRef } from 'react'

const CORRECT_FEEDBACK_MS = 500

export default function useCorrectAutoAdvance({ enabled, questionKey, onAdvance }) {
  const timer = useRef(null)
  const advance = useRef(onAdvance)
  useEffect(() => { advance.current = onAdvance }, [onAdvance])

  const cancel = useCallback(() => {
    if (timer.current != null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  useEffect(() => {
    if (enabled) {
      timer.current = window.setTimeout(() => {
        timer.current = null
        advance.current()
      }, CORRECT_FEEDBACK_MS)
    }
    return cancel
  }, [enabled, questionKey, cancel])

  return cancel
}
