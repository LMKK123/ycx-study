// This is a ceiling, not a fixed review interval. The scheduler determines
// each word's actual interval from its observed review history.
export const WORD_MAX_INTERVAL_DAYS = 999

// ts-fsrs 5.4.2 separates Hard/Good/Easy intervals by at least one day after
// applying maximum_interval, so a saturated Good result can exceed the cap.
// Keep all native memory estimates and the log; limit only the next interval.
export function limitWordReviewInterval(result, now) {
  if (result.card.scheduled_days <= WORD_MAX_INTERVAL_DAYS) return result
  return { ...result, card: { ...result.card, scheduled_days: WORD_MAX_INTERVAL_DAYS,
    due: new Date(+new Date(now) + WORD_MAX_INTERVAL_DAYS * 86400000) } }
}
