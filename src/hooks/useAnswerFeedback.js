import { useCallback, useEffect, useRef, useState } from 'react'
import { playCorrectAnswerSound, playIncorrectAnswerSound, prepareAnswerFeedbackAudio } from '../lib/answerFeedback'

export default function useAnswerFeedback() {
  const [feedbackKey, setFeedbackKey] = useState(null)
  const sequence = useRef(0)
  const timer = useRef(null)

  useEffect(() => {
    // Capture the gesture even when grading awaits a save before returning.
    const prepare = () => prepareAnswerFeedbackAudio()
    document.addEventListener('pointerdown', prepare, true)
    document.addEventListener('keydown', prepare, true)
    return () => {
      document.removeEventListener('pointerdown', prepare, true)
      document.removeEventListener('keydown', prepare, true)
      window.clearTimeout(timer.current)
    }
  }, [])

  const triggerCorrect = useCallback(() => {
    playCorrectAnswerSound()
    setFeedbackKey(++sequence.current)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setFeedbackKey(null), 550)
  }, [])

  const triggerIncorrect = useCallback(() => { playIncorrectAnswerSound() }, [])

  return { triggerCorrect, triggerIncorrect, feedbackKey }
}
