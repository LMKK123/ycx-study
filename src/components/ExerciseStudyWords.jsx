import './ExerciseStudyWords.css'

export default function ExerciseStudyWords({ card, busy, onRemove }) {
  if (!card.wordPairs?.length) return null
  return <ul className="exercise-study-words">
    {card.wordPairs.map((pair, index) => <li key={index}>
      <span>{pair.left} → {pair.right}<small>{pair.chinese}</small></span>
      {onRemove && <button type="button" className="mini-btn danger" disabled={busy}
        aria-label={`删除单词 ${pair.left} → ${pair.right}`} onClick={() => onRemove(card, index)}>删除单词</button>}
    </li>)}
  </ul>
}
