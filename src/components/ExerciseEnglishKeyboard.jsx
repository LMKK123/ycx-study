import { useState } from 'react'
import './ExerciseEnglishKeyboard.css'
import { exerciseBlankMarkers } from '../lib/exerciseAnswerPresentation'


export function exerciseBlankCount(stem = '') {
  return Math.max(1, [...String(stem).matchAll(exerciseBlankMarkers)].length)
}

// The answer fields are display only. All editing is done with the on-screen
// keyboard so focusing a field can never open the device keyboard.
export default function ExerciseEnglishKeyboard({ id, values, onChange, answer, revealed = false, disabled, ready, onSubmit }) {
  const [activeBlank, setActiveBlank] = useState(0)
  const [uppercase, setUppercase] = useState(false)
  const extraKeys = [...new Set(Array.from(String(answer || '').replaceAll('|', ''))
    .filter(character => /[\p{N}\p{P}\p{S}]/u.test(character)))]
  const edit = (character, backspace = false) => {
    if (disabled) return
    let slot = activeBlank
    let next = [...values]
    if (backspace && !next[slot] && slot > 0) {
      slot -= 1
      setActiveBlank(slot)
    }
    if (backspace) next[slot] = (next[slot] || '').slice(0, -1)
    else next[slot] = (next[slot] || '') + character
    onChange(next)
  }
  const key = character => <button type="button" key={character} disabled={disabled} aria-label={`输入 ${character}`} onClick={() => edit(character)}>{character}</button>
  return <div className={`exercise-english-entry${revealed ? ' answer-revealed' : ''}`}>
    <span className="exercise-fill-label" id={`${id}-label`}>{revealed ? '正确答案' : '请填写答案'}</span>
    <div className="exercise-fill-slots" role="group" aria-labelledby={`${id}-label`}>
      {values.map((value, index) => <div className={`exercise-fill-slot${index === activeBlank ? ' current' : ''}`} key={`${id}-${index}`} aria-label={`答案第 ${index + 1} 空`} aria-readonly="true">{value || <span aria-hidden="true">　</span>}</div>)}
    </div>
    {!revealed && <small id={`${id}-keyboard-help`}>直接使用下方英文键盘输入。</small>}
    {!disabled && <div className="exercise-english-keyboard" role="group" aria-label="英文键盘" onPointerDown={event => event.preventDefault()}>
      {['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map(row => <div className="exercise-keyboard-row" key={row}>{Array.from(uppercase ? row.toUpperCase() : row).map(key)}</div>)}
      {!!extraKeys.length && <div className="exercise-keyboard-row exercise-keyboard-extra">{extraKeys.map(key)}</div>}
      <div className="exercise-keyboard-row exercise-keyboard-tools">
        <button type="button" aria-label="大小写切换" aria-pressed={uppercase} onClick={() => setUppercase(previous => !previous)}>{uppercase ? 'ABC' : 'abc'}</button>
        <button type="button" aria-label="退格" onClick={() => edit('', true)}>⌫</button>
        {values.length > 1 && <button type="button" aria-label="下一个空" onClick={() => setActiveBlank(index => (index + 1) % values.length)}>下一个空</button>}
        <button type="button" className="exercise-keyboard-space" onClick={() => edit(' ')}>空格</button>
        <button type="button" className="exercise-keyboard-submit" disabled={!ready} onClick={onSubmit}>提交</button>
      </div>
    </div>}
  </div>
}
