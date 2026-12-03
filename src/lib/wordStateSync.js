// Only observed answers produce memory updates. Keep the timestamp predicate
// inside the database write so another device cannot race a separate read.
export async function saveReviewedWordState(client, state, checkUser = () => {}) {
  if (!state?.learner_id || !state.word_id || !state.last_review_at || !Number.isFinite(Date.parse(state.last_review_at))) {
    throw new Error('只有实际作答的单词记录可以同步。')
  }
  const reviewedAt = new Date(state.last_review_at).toISOString()
  checkUser()
  // Create missing rows without replacing a row another device just created.
  const inserted = await client.from('learner_word_states').upsert(state, {
    onConflict: 'learner_id,word_id', ignoreDuplicates: true
  })
  if (inserted.error) throw inserted.error
  checkUser()
  // Postgres rechecks this condition after acquiring the row lock. Equal-time
  // retries retain the first saved result instead of replaying a stale snapshot.
  const updated = await client.from('learner_word_states').update(state)
    .eq('learner_id', state.learner_id).eq('word_id', state.word_id)
    .or(`last_review_at.is.null,last_review_at.lt.${reviewedAt}`)
  if (updated.error) throw updated.error
  checkUser()
}
