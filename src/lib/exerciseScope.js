// A reserved ID namespace separates classroom content on both data backends.
// Existing sets continue to belong to daily exercises.
export const CLASSROOM_SET_PREFIX = 'classroom-set-'
export const CLASSROOM_NAME_PREFIX = '[classroom] '

export function matchesExerciseScope(set, scope = 'daily') {
  const classroom = String(set.id || '').startsWith(CLASSROOM_SET_PREFIX)
  return scope === 'classroom' ? classroom : !classroom
}
