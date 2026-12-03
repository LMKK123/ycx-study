// Track completed application saves, rather than individual HTTP requests:
// one record may need several requests or a revision-conflict retry.
const accounts = new Map()
const notify = () => window.dispatchEvent(new Event('study-cloud-sync-changed'))
function account(user) {
  if (!accounts.has(user)) accounts.set(user, { active: 0, total: 0, completed: 0, failures: new Map(), checking: 0, checked: false, checkError: '', local: false })
  return accounts.get(user)
}
export function cloudSyncStatus(user) {
  const state = account(user)
  return { ...state, failures: state.failures.size, error: [...state.failures.values()][0]?.message || state.checkError }
}
export async function trackCloudOperation(user, key, run, { checking = false, confirmed = () => true } = {}) {
  const state = account(user)
  if (checking) state.checking++
  else {
    if (!state.active && !state.failures.size) { state.total = 0; state.completed = 0 }
    if (!state.failures.delete(key)) state.total++
    state.active++
  }
  notify()
  try {
    const result = await run()
    const saved = confirmed(result)
    state.local = !saved
    if (checking) {
      state.checked = saved; state.checkError = ''
      if (saved) for (const [id, failure] of state.failures) {
        if (failure.localOnly) { state.failures.delete(id); state.completed++ }
      }
    }
    else if (saved) { state.completed++; state.checked = true }
    else state.failures.set(key, { message: '记录暂存在本机，等待云端恢复', localOnly: true })
    return result
  } catch (error) {
    if (checking) { state.checked = false; state.checkError = error?.message || '暂时无法确认云端状态' }
    else state.failures.set(key, { message: error?.message || '记录上传失败', localOnly: false })
    throw error
  } finally {
    if (checking) state.checking--
    else state.active--
    notify()
  }
}
