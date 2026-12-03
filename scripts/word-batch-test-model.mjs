// In-memory HTTP model for browser tests. Real SQL is verified separately.
export function applyBatchModel(profile, db, body) {
  if (body.p_revision !== profile.revision) return false
  const next = structuredClone(profile)
  for (const change of body.p_changes) {
    let object = next.data
    for (const key of change.path.slice(0, -1)) object = object[key] ||= {}
    const key = change.path.at(-1)
    if (change.remove) delete object[key]
    else object[key] = structuredClone(change.value)
  }
  for (const { question, event } of body.p_answers) {
    const q = question || { ...event.log, id: event.log.question_id }
    let row = db.word_quiz_questions.find(r => r.id === q.id)
    if (!row && q.retry) db.word_quiz_questions.push(row = { ...q })
    if (event) {
      if (!db.word_review_logs.some(r => r.question_id === event.log.question_id)) db.word_review_logs.push(structuredClone(event.log))
      const old = db.learner_word_states.find(r => r.learner_id === event.state.learner_id && r.word_id === event.state.word_id)
      if (!old) db.learner_word_states.push(structuredClone(event.state))
      else if (!old.last_review_at || Date.parse(old.last_review_at) < Date.parse(event.state.last_review_at)) Object.assign(old, event.state)
    }
    if (row && row.selected_option == null) Object.assign(row, {
      selected_option: q.selected_option, is_correct: q.is_correct, answered_at: q.answered_at
    })
  }
  for (const completion of body.p_completed) {
    const session = db.word_quiz_sessions.find(r => r.id === completion.id)
    if (session && session.status !== 'completed') Object.assign(session, { status: 'completed', completed_at: completion.at })
  }
  next.revision++
  Object.assign(profile, next)
  return true
}

export function applyGrowthChangesModel(data, changes) {
  const next = structuredClone(data)
  for (const change of changes) {
    let object = next
    for (const key of change.path.slice(0, -1)) object = object[key] ||= {}
    if (change.remove) delete object[change.path.at(-1)]
    else object[change.path.at(-1)] = structuredClone(change.value)
  }
  return next
}
