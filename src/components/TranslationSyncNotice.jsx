import { useEffect, useState } from 'react'
import { pendingTranslations, retryTranslations, TRANSLATION_SYNC_EVENT } from '../store/translationOutbox.js'
import './TranslationExercise.css'

export default function TranslationSyncNotice() {
  const [entries, setEntries] = useState(() => pendingTranslations())
  useEffect(() => {
    const update = () => setEntries(pendingTranslations())
    window.addEventListener(TRANSLATION_SYNC_EVENT, update)
    window.addEventListener('online', retryTranslations)
    void retryTranslations()
    return () => { window.removeEventListener(TRANSLATION_SYNC_EVENT, update); window.removeEventListener('online', retryTranslations) }
  }, [])
  return entries.length ? <div className="translation-sync" role="status">{entries.length} 次翻译已保存在本机，{entries.some(entry => entry.error) ? '云端同步失败，记录保留。' : '正在后台同步。'}{entries.some(entry => entry.error) && <><span>{entries.find(entry => entry.error).error}</span><button type="button" onClick={retryTranslations}>重试同步</button></>}</div> : null
}
