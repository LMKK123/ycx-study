// A dictation round always belongs to one textbook unit. Keep import order
// when units have the same priority.
export function selectCourseUnit(units, spelling, date) {
  return units.map((unit, index) => {
    const due = unit.active && unit.words?.length
      ? unit.words.filter(word => !spelling[word.id]?.nextDate || spelling[word.id].nextDate <= date)
      : []
    return {
      unit,
      index,
      due,
      wrong: due.reduce((total, word) => total + Number(spelling[word.id]?.wrong || 0), 0),
      newCount: due.filter(word => !spelling[word.id]).length
    }
  }).filter(item => item.due.length)
    .sort((a, b) => b.wrong - a.wrong || b.newCount - a.newCount || a.index - b.index)[0]?.unit || null
}
