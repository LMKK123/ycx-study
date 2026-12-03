import { useState } from 'react'
import WordPracticeSurface from './WordPracticeSurface'
import AutoFitWord from './AutoFitWord'

function shuffle(words) {
  const result = [...words]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

// Matching is practice only; grading never submits learning observations.
export default function WordMatchingGame({ words, round = 0, totalRounds = 1, busy = false, continueLabel = '继续', onContinue }) {
  const [leftWords, setLeftWords] = useState(words)
  const [rightWords, setRightWords] = useState(() => {
    const shuffled = shuffle(words)
    return words.length > 1 && shuffled.every((word, i) => word.id === words[i].id)
      ? [...shuffled.slice(1), shuffled[0]] : shuffled
  })
  const [selected, setSelected] = useState({ left: null, right: null })
  const [pairs, setPairs] = useState({})
  const [result, setResult] = useState(null)
  const [solved, setSolved] = useState(0)
  const entries = Object.entries(pairs)
  const complete = result && result.wrongLeft.length === 0

  const select = (side, word) => {
    if (result || busy) return
    const nextPairs = { ...pairs }
    // Clicking a numbered card releases its pair so it can be changed.
    const linkedLeft = side === 'left' ? word.id : entries.find(([, right]) => right === word.id)?.[0]
    if (linkedLeft != null) delete nextPairs[linkedLeft]
    const next = { ...selected, [side]: selected[side] === word.id ? null : word.id }
    if (next.left != null && next.right != null) {
      nextPairs[next.left] = next.right
      setSelected({ left: null, right: null })
    } else setSelected(next)
    setPairs(nextPairs)
  }

  const grade = () => {
    if (result || entries.length !== leftWords.length) return
    const correctLeft = [], wrongLeft = [], wrongRight = []
    for (const [leftId, rightId] of entries) {
      const left = leftWords.find(word => word.id === leftId)
      const right = rightWords.find(word => word.id === rightId)
      // Identical translations remain interchangeable, including during retries.
      if (left.id === right.id || left.chinese.trim() === right.chinese.trim()) correctLeft.push(leftId)
      else { wrongLeft.push(leftId); wrongRight.push(rightId) }
    }
    setResult({ correctLeft, wrongLeft, wrongRight })
  }

  const retry = () => {
    setSolved(solved + result.correctLeft.length)
    setLeftWords(leftWords.filter(word => result.wrongLeft.includes(word.id)))
    setRightWords(shuffle(rightWords.filter(word => result.wrongRight.includes(word.id))))
    setPairs({}); setSelected({ left: null, right: null }); setResult(null)
  }

  const pairIndex = (side, id) => entries.findIndex(([left, right]) => (side === 'left' ? left : right) === id)
  const itemClass = (side, word) => {
    if (result) {
      const wrong = side === 'left' ? result.wrongLeft : result.wrongRight
      return wrong.includes(word.id) ? 'pair-wrong' : 'pair-correct'
    }
    if (selected[side] === word.id) return 'selected'
    return pairIndex(side, word.id) >= 0 ? 'paired' : ''
  }

  return <WordPracticeSurface as="section" className="word-matching">
    <div className="word-matching-round">第 {round + 1} / {totalRounds} 轮 · {words.length} 个单词{leftWords.length < words.length ? ` · 重配 ${leftWords.length} 个错词` : ''}</div>
    <h1>点击配对</h1>
    <p>全部配好后统一检查；点击编号卡片可以修改。</p>
    <div className="word-matching-columns">
      {['left', 'right'].map(side => <div key={side} className="word-matching-column" role="group" aria-label={side === 'left' ? '英文单词' : '中文意思'}>
        {(side === 'left' ? leftWords : rightWords).map(word => {
          const number = pairIndex(side, word.id)
          return <button type="button" key={word.id}
            className={`${itemClass(side, word)}${number >= 0 ? ' has-pair-number' : ''}`}
            disabled={!!result || busy} aria-pressed={selected[side] === word.id} onClick={() => select(side, word)}>
            {number >= 0 && <span className="word-matching-pair-number" aria-hidden="true"><span>{number + 1}</span></span>}
            {side === 'left' ? <AutoFitWord as="span">{word.spelling}</AutoFitWord> : <span>{word.chinese}</span>}
          </button>
        })}
      </div>)}
    </div>
    <div className="word-matching-status" role="status" aria-live="polite">
      {complete ? <strong className="word-matching-success">✓ 全部配对正确！</strong>
        : result ? `本次答对 ${result.correctLeft.length} 个，${result.wrongLeft.length} 个需要重新配对。`
          : `已选 ${entries.length} / ${leftWords.length} 组${solved ? ` · 已保留 ${solved} 个正确配对` : ''}`}
    </div>
    <div className="word-matching-action">
      {complete ? <button type="button" className="word-matching-continue" disabled={busy} onClick={onContinue}>{continueLabel}</button>
        : result ? <button type="button" className="word-matching-retry" onClick={retry}>重新配对 {result.wrongLeft.length} 个错词</button>
          : <button type="button" className="word-matching-submit" disabled={entries.length !== leftWords.length} onClick={grade}>检查答案</button>}
    </div>
  </WordPracticeSurface>
}
