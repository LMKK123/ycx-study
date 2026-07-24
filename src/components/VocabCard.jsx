import { useMemo, useState } from 'react'
import { parseCard, colorForGroup, isMatch } from '../utils/wordParse'

// One study card. Flow: forward (fill English) -> reverse (fill Chinese) -> result.
// Pass requires BOTH correct. Practice mode adds hold-to-reveal and allows retry.
export default function VocabCard({ word, mode, onFinish }) {
  const card = useMemo(() => parseCard(word.en, word.cn), [word])
  const isPractice = mode === 'practice'

  const [step, setStep] = useState('forward') // forward | reverse | result
  const [enInput, setEnInput] = useState('')
  const [cnInput, setCnInput] = useState('')
  const [enCorrect, setEnCorrect] = useState(null)
  const [cnCorrect, setCnCorrect] = useState(null)
  const [reveal, setReveal] = useState(false)
  const [saving, setSaving] = useState(false)

  const passed = enCorrect === true && cnCorrect === true

  // Render a sentence, replacing the target group with an input (or blank).
  const renderSentence = (segs, { blank = false, value = '', onChange = () => {} }) =>
    segs.map((s, i) => {
      if (s.group === card.target && blank) {
        const color = colorForGroup(s.group)
        return (
          <input
            key={i}
            className="blank-input"
            value={value}
            placeholder="填在这里"
            aria-label={/[\u4e00-\u9fa5]/.test(s.text) ? '填写中文答案' : '填写英文答案'}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                step === 'forward' ? submitForward() : submitReverse()
              }
            }}
            autoFocus
            style={{
              width: `${Math.min(18, Math.max(6, (value.length || 5) + 1))}ch`,
              '--segment-color': color
            }}
          />
        )
      }
      const color = colorForGroup(s.group)
      return (
        <span
          key={i}
          className={color ? 'sentence-segment' : undefined}
          style={color ? { color, '--segment-color': color } : undefined}
        >
          {s.text}
        </span>
      )
    })

  const submitForward = () => {
    if (!enInput.trim()) return
    setEnCorrect(isMatch(enInput, card.enAnswer))
    setStep('reverse')
    setReveal(false)
  }

  const submitReverse = async () => {
    if (!cnInput.trim() || saving) return
    const ok = isMatch(cnInput, card.cnAnswer, true)
    setCnCorrect(ok)
    const finalEn = enCorrect
    const finalCn = ok
    if (!isPractice) {
      setSaving(true)
      try {
        await onFinish({
          wordId: word.id,
          passed: finalEn && finalCn,
          errorDelta: Number(!finalEn) + Number(!finalCn)
        })
      } catch {
        return
      } finally {
        setSaving(false)
      }
    }
    setStep('result')
    setReveal(false)
  }

  const retry = () => {
    setStep('forward')
    setEnInput(''); setCnInput('')
    setEnCorrect(null); setCnCorrect(null)
    setReveal(false)
  }

  const holdProps = isPractice
    ? {
        onPointerDown: () => setReveal(true),
        onPointerUp: () => setReveal(false),
        onPointerLeave: () => setReveal(false),
        onPointerCancel: () => setReveal(false),
        onKeyDown: (e) => {
          if (e.key === ' ' || e.key === 'Enter') setReveal(true)
        },
        onKeyUp: () => setReveal(false),
        onBlur: () => setReveal(false),
        onContextMenu: (e) => e.preventDefault()
      }
    : {}

  return (
    <div className="vocab-card">
      {step === 'forward' && (
        <>
          <div className="vocab-step-tag">① 填英文</div>
          <div className="vocab-sentence">
            {renderSentence(card.enSegs, {
              blank: true, value: enInput, onChange: setEnInput, disabled: false
            })}
          </div>
          <div className="vocab-hint-label">完整中文</div>
          <div className="vocab-sentence cn">
            {renderSentence(card.cnSegs, { blank: false })}
          </div>

          {isPractice && reveal && (
            <div className="reveal-answer">答案：{card.enAnswer}</div>
          )}

          <div className="vocab-actions">
            {isPractice && (
              <button className="mini-btn hold-btn" {...holdProps}>👀 按住看答案</button>
            )}
            <button
              className="primary-btn slim"
              onClick={submitForward}
              disabled={!enInput.trim()}
            >
              下一步 ›
            </button>
          </div>
        </>
      )}

      {step === 'reverse' && (
        <>
          <div className="vocab-step-tag">② 填中文</div>
          <div className="vocab-hint-label">完整英文</div>
          <div className="vocab-sentence">
            {renderSentence(card.enSegs, { blank: false })}
          </div>
          <div className="vocab-sentence cn">
            {renderSentence(card.cnSegs, {
              blank: true, value: cnInput, onChange: setCnInput, disabled: false
            })}
          </div>

          {isPractice && reveal && (
            <div className="reveal-answer">答案：{card.cnAnswer}</div>
          )}

          <div className="vocab-actions">
            {isPractice && (
              <button className="mini-btn hold-btn" {...holdProps}>👀 按住看答案</button>
            )}
            <button
              className="primary-btn slim"
              onClick={submitReverse}
              disabled={!cnInput.trim() || saving}
            >
              {saving ? '保存成绩中…' : '提交'}
            </button>
          </div>
        </>
      )}

      {step === 'result' && (
        <>
          <div className={`vocab-result ${passed ? 'pass' : 'fail'}`}>
            {passed ? '🎉 过关！' : '😢 未过关'}
          </div>
          <div className="vocab-answer-row">
            <div className={enCorrect ? 'ok' : 'no'}>
              <strong>英文 {enCorrect ? '✓' : '✗'}</strong>
              <span>正确答案：{card.enAnswer}</span>
              {!enCorrect && <small>你的答案：{enInput || '未填写'}</small>}
            </div>
            <div className={cnCorrect ? 'ok' : 'no'}>
              <strong>中文 {cnCorrect ? '✓' : '✗'}</strong>
              <span>正确答案：{card.cnAnswer}</span>
              {!cnCorrect && <small>你的答案：{cnInput || '未填写'}</small>}
            </div>
          </div>
          {!passed && !isPractice && (
            <div className="result-note">本题已完成一次，已自动收入错题本。</div>
          )}
          <div className="vocab-actions">
            {isPractice && <button className="mini-btn" onClick={retry}>再做一次</button>}
            <button className="primary-btn slim" onClick={() => onFinish({ next: true })}>
              下一题 ›
            </button>
          </div>
        </>
      )}
    </div>
  )
}
