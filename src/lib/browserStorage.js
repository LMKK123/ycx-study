// IndexedDB is the only write destination. Synchronous readers use the snapshot
// hydrated before either native login or React can accept user input.
const DATABASE = 'study-browser-storage-v1'
const STORE = 'records'
const MIGRATION = '__migration:web-storage-v1'
const owned = key => key.startsWith('study-') || key.startsWith('raz-react-progress-v2') || key === 'answerFeedbackMuted'

function createStorage() {
  const values = new Map()
  let opening, initialization, channel
  const notify = keys => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('study-storage-changed', { detail: { keys } }))
  }
  const open = () => opening ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onerror = () => { opening = null; reject(request.error) }
    request.onblocked = () => { opening = null; reject(new Error('本机存储正在升级，请关闭其他学习页面后刷新重试。')) }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); opening = null; initialization = null }
      resolve(db)
    }
  })
  async function readEntries(db, prefix = '') {
    return new Promise((resolve, reject) => {
      const rows = [], tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).openCursor(prefix ? IDBKeyRange.bound(prefix, prefix + '\uffff') : undefined)
      request.onsuccess = () => {
        const cursor = request.result
        if (cursor) { rows.push([cursor.key, cursor.value]); cursor.continue() }
      }
      tx.oncomplete = () => resolve(rows)
      tx.onabort = tx.onerror = () => reject(tx.error || request.error)
    })
  }
  async function oldGrowthEntries() {
    // Old backups can exist without a Web Storage pointer. Copy every record;
    // keep that database intact for recovery if a migration fails.
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('study-growth-cache-v1', 1)
      let absent = false
      request.onupgradeneeded = () => { absent = true; request.transaction.abort() }
      request.onerror = () => absent ? resolve([]) : reject(request.error)
      request.onblocked = () => reject(new Error('旧学习档案正在使用中，请关闭其他学习页面后重试。'))
      request.onsuccess = async () => {
        const db = request.result
        try {
          if (!db.objectStoreNames.contains(STORE)) { resolve([]); return }
          resolve((await readEntries(db)).map(([key, value]) => [key, JSON.stringify(value)]))
        } catch (error) { reject(error) }
        finally { db.close() }
      }
    })
  }
  async function migrate(db) {
    if (values.has(MIGRATION)) return
    const imported = new Map(await oldGrowthEntries())
    let readable = true
    // The only legacy Web Storage reads. Never erase the recovery originals.
    // A committed marker prevents stale records being re-imported on reload.
    for (const name of ['localStorage', 'sessionStorage']) {
      let legacy
      try { legacy = globalThis[name] } catch { readable = false; continue }
      try {
        for (let i = 0; i < (legacy?.length || 0); i++) {
          const key = legacy.key(i)
          if (!key || !owned(key)) continue
          const raw = legacy.getItem(key)
          let row
          try { row = JSON.parse(raw) } catch { /* Preserve unreadable originals. */ }
          if (key.startsWith('study-growth-v1:') && row?.storage === 'indexeddb') {
            if (!imported.has(key) && !row.synced) throw new Error('旧学习档案无法读取，请保留网站数据并联系维护者。')
          } else if (raw !== null && (name === 'localStorage' || !imported.has(key))) imported.set(key, raw)
        }
      } catch (error) {
        if (error?.name === 'SecurityError') readable = false
        else throw error
      }
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE)
      // Another tab may have completed migration (or signed out) while this
      // tab was reading the old database. Check the marker inside the lock.
      const marker = store.get(MIGRATION)
      marker.onsuccess = () => {
        if (marker.result !== undefined) return
        for (const [key, value] of imported) {
          const request = store.get(key)
          request.onsuccess = () => { if (request.result === undefined) store.put(value, key) }
        }
        if (readable) store.put('done', MIGRATION)
      }
      tx.oncomplete = resolve
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('旧学习记录迁移失败，请保留网站数据后重试。'))
    })
  }
  const api = {
    ready() {
      return initialization ||= (async () => {
        const db = await open()
        for (const [key, value] of await readEntries(db)) values.set(key, value)
        await migrate(db)
        values.clear()
        for (const [key, value] of await readEntries(db)) values.set(key, value)
        if (!channel && typeof BroadcastChannel !== 'undefined') {
          channel = new BroadcastChannel(DATABASE)
          channel.onmessage = async event => {
            const keys = event.data?.keys
            if (!Array.isArray(keys) || !keys.every(key => typeof key === 'string')) return
            try { await Promise.all(keys.map(key => api.refresh(key, true))); notify(keys) }
            catch { /* Explicit reads retry a temporarily closed DB. */ }
          }
        }
      })().catch(error => { initialization = null; throw error })
    },
    getItem(key) { return values.get(key) ?? null },
    keys(prefix = '') { return [...values.keys()].filter(key => key !== MIGRATION && key.startsWith(prefix)) },
    key(index) { return [...values.keys()].filter(key => key !== MIGRATION)[index] ?? null },
    get length() { return values.size - Number(values.has(MIGRATION)) },
    async batch(changes) {
      await api.ready()
      const db = await open()
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE)
        for (const [key, value] of changes) {
          if (value === null) store.delete(key)
          else store.put(String(value), key)
        }
        tx.oncomplete = resolve
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('本机记录保存失败，请保留页面后重试。'))
      })
      for (const [key, value] of changes) {
        if (value === null) values.delete(key)
        else values.set(key, String(value))
      }
      const keys = changes.map(([key]) => key)
      channel?.postMessage({ keys })
      notify(keys)
    },
    async refresh(prefix = '', exact = false) {
      await api.ready()
      const db = await open()
      if (exact) {
        const value = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, 'readonly'), request = tx.objectStore(STORE).get(prefix)
          tx.oncomplete = () => resolve(request.result)
          tx.onabort = tx.onerror = () => reject(tx.error || request.error)
        })
        if (value === undefined) values.delete(prefix)
        else values.set(prefix, value)
      } else {
        const rows = await readEntries(db, prefix)
        for (const key of values.keys()) if (key.startsWith(prefix)) values.delete(key)
        for (const [key, value] of rows) values.set(key, value)
      }
    },
    // Mutations resolve only after the transaction commits; a failed write
    // never contaminates the in-memory snapshot or reports a successful save.
    async updateItem(key, update) {
      await api.ready()
      const db = await open()
      let value
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE), request = store.get(key)
        request.onsuccess = () => {
          try {
            value = update(request.result ?? null)
            if (value === null) store.delete(key)
            else { value = String(value); store.put(value, key) }
          } catch (error) { tx.abort(); reject(error) }
        }
        tx.oncomplete = resolve
        tx.onabort = tx.onerror = () => reject(tx.error || request.error || new Error('本机记录保存失败，请保留页面后重试。'))
      })
      if (value === null) values.delete(key)
      else values.set(key, value)
      channel?.postMessage({ keys: [key] })
      notify([key])
      return value
    },
    setItem(key, value) { return api.updateItem(key, () => String(value)) },
    removeItem(key) { return api.updateItem(key, () => null) }
  }
  return api
}

// Native startup and the lazy React bundle share one hydrated snapshot.
export const browserStorage = globalThis.__studyIndexedStorageV1 ||= createStorage()
