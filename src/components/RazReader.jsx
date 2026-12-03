import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HoldToAssess } from './ReadAloudPanel'
import { canAssessSegment, stopReadAloud } from '../lib/readAloud'
import { playWord } from './WordSpeaker'
import './RazReader.css'
import { publicAssetUrl } from '../lib/publicAssets.js'

export default function RazReader({ username, onClose }) {
  const frame = useRef(null)
  const [page, setPage] = useState(null)
  const [audioError, setAudioError] = useState('')
  const pageRef = useRef(null)
  const recording = useRef(false)
  const url = useMemo(() => {
    const value = new URL(publicAssetUrl('raz-reader/index.html'), window.location.origin)
    value.searchParams.set('embedded', '1')
    value.searchParams.set('profile', username)
    value.searchParams.set('parentOrigin', window.location.origin)
    return value
  }, [username])
  const send = useCallback((type, extra = {}) => frame.current?.contentWindow?.postMessage({ type, ...extra }, url.origin), [url])
  const onActivity = useCallback(active => {
    recording.current = active
    if (active) { stopReadAloud(); send('study-reader-stop') }
    send('study-reader-recording', { active })
  }, [send])
  const onAssessment = useCallback(record => {
    if (record.itemId === pageRef.current?.key) send('study-reader-score', { key: pageRef.current.key, record })
  }, [send])
  useEffect(() => {
    const receive = async event => {
      if (event.source !== frame.current?.contentWindow || event.origin !== url.origin) return
      const data = event.data
      if (data?.type === 'study-reader-page') {
        if (data.page !== null && (!data.page || typeof data.page.key !== 'string' || data.page.key.length > 180 || typeof data.page.text !== 'string' || data.page.text.length > 4000)) return
        stopReadAloud(); pageRef.current = data.page; setPage(data.page); setAudioError('')
      }
      if (data?.type === 'study-reader-audio-start') stopReadAloud()
      if (data?.type === 'study-reader-word' && !recording.current && data.key === pageRef.current?.key && typeof data.word === 'string' && /^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(data.word) && data.word.length <= 80) {
        send('study-reader-stop'); setAudioError('')
        const key = data.key
        try { await playWord({ spelling: data.word }) }
        catch (error) { if (pageRef.current?.key === key) setAudioError(error.message) }
      }
    }
    window.addEventListener('message', receive)
    return () => { window.removeEventListener('message', receive); stopReadAloud() }
  }, [url, send])
  // Same scoring and persistence as practice; credentials stay in the parent app.
  const reference = (page?.text || '').replace(/[“”]/g, '"').replace(/[—–]/g, '-').replace(/[()]/g, ' ').replace(/^[\s"'’]+/, '').trim()
  const segment = { key: 'page', text: reference, label: '绘本跟读' }
  const canRecord = page && canAssessSegment(segment) && reference.length <= 1000 && reference.split(/\s+/).length <= 100
  const back = () => { stopReadAloud(); if (page) send('study-reader-shelf'); else onClose() }
  return <section className="raz-reader-page" aria-label="绘本点读">
    <header className="raz-reader-header">
      <button type="button" onClick={back}>{page ? '‹ 返回书架' : '‹ 返回学习首页'}</button>
      <strong>{page?.title || '绘本点读'}</strong>
    </header>
    <iframe ref={frame} className="raz-reader-frame" title="RAZ 绘本点读" src={url.href} allow="autoplay; microphone" />
    {page && <footer className="raz-reader-recording readaloud-panel" aria-label="绘本录音评分" onPointerDownCapture={() => send('study-reader-stop')} onKeyDownCapture={event => { if ([' ', 'Enter'].includes(event.key)) send('study-reader-stop') }}>
      {canRecord ? <HoldToAssess key={page.key} item={{ id: page.key, setId: page.bookId, itemType: 'picture_book' }} segment={segment} onActivity={onActivity} onAssessment={onAssessment} compact />
        : <><button className="readaloud-hold" disabled>🎙 按住录音评分</button><small>{page.text ? '本页英文需校对或分段，补齐后即可录音评分' : '本页待补充英文文本，补齐后即可录音评分'}</small></>}
      {audioError && <small role="status">{audioError}</small>}
    </footer>}
  </section>
}
