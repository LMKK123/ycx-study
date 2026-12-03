import { useCallback, useEffect, useRef, useState } from 'react'
import { getStudyRoom } from '../store/classmates'
import { toStudyKey } from '../utils/date'
import { startIdlePolling } from '../lib/idlePolling'

export default function useStudyRoom(username, adminUser) {
  const [room, setRoom] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++generation.current
    try {
      const next = await getStudyRoom(toStudyKey())
      if (request !== generation.current) return
      setRoom(next)
      setError('')
    } catch (e) {
      if (request === generation.current) setError(e?.message || '同桌信息暂时无法读取')
    } finally {
      if (request === generation.current) setLoading(false)
    }
  }, [username, adminUser])
  useEffect(() => {
    setRoom(null)
    setError('')
    setLoading(true)
    const stop = startIdlePolling(refresh)
    window.addEventListener('study-avatar-changed', refresh)
    return () => {
      generation.current++
      stop()
      window.removeEventListener('study-avatar-changed', refresh)
    }
  }, [refresh])
  return { room, error, loading, refresh }
}
