// Poll only while someone is using the page. Writes keep their own immediate
// synchronization; these reads only discover changes made on other devices.
export function startIdlePolling(refresh, { intervalMs = 120000, idleMs = 120000, minGapMs = 15000 } = {}) {
  let lastActivity = Date.now(), lastStarted = -Infinity
  let timer, pending = false, stopped = false
  const available = () => document.visibilityState !== 'hidden' && navigator.onLine !== false
  const clear = () => { clearTimeout(timer); timer = undefined }
  const schedule = delay => { clear(); if (!stopped && available()) timer = setTimeout(run, delay) }
  async function run() {
    clear()
    if (stopped || pending || !available() || Date.now() - lastActivity >= idleMs) return
    const gap = minGapMs - (Date.now() - lastStarted)
    if (gap > 0) { schedule(gap); return }
    pending = true
    lastStarted = Date.now()
    try { await refresh() } catch { /* Keep the last local snapshot and retry on return. */ }
    finally {
      pending = false
      if (!stopped && Date.now() - lastActivity < idleMs) schedule(intervalMs)
    }
  }
  function activity() {
    const idle = Date.now() - lastActivity >= idleMs
    lastActivity = Date.now()
    if (idle) void run()
  }
  function resume() {
    if (!available()) { clear(); return }
    lastActivity = Date.now()
    void run()
  }
  const passive = { passive: true }
  for (const name of ['pointerdown', 'touchstart', 'keydown']) window.addEventListener(name, activity, passive)
  for (const name of ['online', 'offline', 'focus', 'pageshow']) window.addEventListener(name, resume)
  document.addEventListener('visibilitychange', resume)
  void run()
  return () => {
    stopped = true
    clear()
    for (const name of ['pointerdown', 'touchstart', 'keydown']) window.removeEventListener(name, activity)
    for (const name of ['online', 'offline', 'focus', 'pageshow']) window.removeEventListener(name, resume)
    document.removeEventListener('visibilitychange', resume)
  }
}
