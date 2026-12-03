import { translationUnits } from '../lib/translation.js'

export function TranslationStem({ question, result }) {
  const units = translationUnits(question), matches = new Map(result?.units?.map(unit => [unit.id, unit.matched]) || [])
  let cursor = 0
  return <span className="translation-stem">{units.map(unit => {
    const gap = question.stem.slice(cursor, unit.start); cursor = unit.end
    const matched = matches.get(unit.id)
    return <span key={unit.id}>{gap}<span className={matched === undefined ? '' : matched ? 'translation-hit' : 'translation-miss'}>{unit.text}</span></span>
  })}{question.stem.slice(cursor)}</span>
}

