import { parseExerciseRecording } from '../lib/exerciseTypes'

export default function ExerciseRecordingAnswer({ value }) {
  const clip = parseExerciseRecording(value)
  return clip ? <span className="exercise-recorded-answer"><span>已提交录音 · {Math.ceil(clip.duration)} 秒</span><audio src={clip.url} controls preload="none" aria-label="回听学生录音" /></span> : <span>录音记录不可用</span>
}
