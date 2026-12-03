import { exerciseBlankMarkers, exerciseFillAnswers } from '../lib/exerciseAnswerPresentation'
import './ExerciseAnswerMark.css'

export function ExerciseMistakeStatus({ question }) {
  return <div className="exercise-mistake-status">
    {question.corrected && <span className="exercise-mistake-corrected">已订正</span>}
    <small className="exercise-mistake-counts" aria-label="本题当日作答统计">
      <span>作答 {question.attemptCount} 次</span><span>答对 {question.correctCount} 次</span>
    </small>
  </div>
}

export function ExerciseChoiceLetter({ index, correct = false }) {
  return <span className={`exercise-choice-letter${correct ? ' is-correct' : ''}`} aria-hidden="true">
    {String.fromCharCode(65 + index)}
    {correct && <svg className="exercise-ink-circle" viewBox="0 0 60 54" fill="none" aria-hidden="true">
      <path d="M43 45C30 51 12 46 7 34C1 21 12 7 27 5C42 2 54 12 54 26C55 33 51 39 48 41" strokeWidth="5" opacity=".14" />
      <path d="M42 46C28 50 12 45 7 33C2 20 13 7 28 5C42 3 54 13 54 26C54 32 51 38 48 41" strokeWidth="2.8" opacity=".85" />
      <path d="M8 31C4 19 15 7 29 6C43 4 53 15 53 26" strokeWidth="1.1" opacity=".45" />
    </svg>}
  </span>
}

export function ExerciseAnsweredStem({ question, reveal = true }) {
  if (!reveal || question.questionType !== 'fill') return question.stem
  const parts = String(question.stem || '').split(exerciseBlankMarkers)
  if (parts.length < 2) return question.stem
  const answers = exerciseFillAnswers(question)
  return parts.map((part, index) => <span key={index}>{part}{index < parts.length - 1 &&
    <span className="exercise-inline-correct-answer">{answers[index] || '___'}</span>}</span>)
}

export function ExerciseReviewOptions({ question }) {
  if (!question.options?.length) return null
  return <ol className="exercise-review-options" aria-label="题目选项">{question.options.map((option, index) => <li key={index}>
    <ExerciseChoiceLetter index={index} correct={question.correctIndex === index} /><span>{option}</span>
  </li>)}</ol>
}
