import { useEffect, useRef, useState } from 'react'
import { getStudentCollection, adjustStudentCollectible } from '../store/growth'
import { collectionItemsForUser, qualityOf } from '../data/collectibles'
import CollectibleArt from './CollectibleArt'
import Modal from './Modal'
import './StudentCollectibles.css'
import { useCollectionCatalog } from '../hooks/useCollectionCatalog'
import { loadCollectionCatalog } from '../store/collectionCatalog'

export function StudentCollectibles({ username, onBusyChange }) {
  useCollectionCatalog()
  const [collection, setCollection] = useState(null)
  const [search, setSearch] = useState('')
  const [onlyOwned, setOnlyOwned] = useState(false)
  const [quantity, setQuantity] = useState('1')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const alive = useRef(true)
  const locked = useRef(false)
  const request = useRef(0)
  const items = collectionItemsForUser(username, collection?.inventory)
  const amount = Number(quantity)
  const validAmount = Number.isSafeInteger(amount) && amount > 0 && amount <= 999

  const load = async () => {
    if (locked.current) return
    const id = ++request.current
    setLoading(true); setError(''); setNotice('')
    try {
      const [next] = await Promise.all([getStudentCollection(username), loadCollectionCatalog()])
      if (alive.current && request.current === id) { setCollection(next); setNeedsRefresh(false) }
    } catch (e) {
      if (alive.current && request.current === id) { setError(e.message || '读取藏品失败'); setNeedsRefresh(true) }
    } finally { if (alive.current && request.current === id) setLoading(false) }
  }
  useEffect(() => {
    alive.current = true
    setCollection(null)
    load()
    return () => { alive.current = false; request.current++ }
  }, [username])

  const adjust = async (item, direction) => {
    if (locked.current || !validAmount || !collection || needsRefresh) return
    const delta = direction > 0 ? amount : -Math.min(amount, collection.inventory[item.id] || 0)
    if (!delta) return
    locked.current = true; setBusy(true); onBusyChange?.(true); setError(''); setNotice('')
    try {
      const next = await adjustStudentCollectible(username, item.id, delta)
      if (alive.current) { setCollection(next); setNotice(`已为 ${username} ${delta > 0 ? '添加' : '移除'} ${Math.abs(delta)} 件「${item.name}」，已保存到云端。`) }
    } catch (e) {
      if (alive.current) { setError(`${e.message || '保存失败'}。请刷新核对数量后再操作。`); setNeedsRefresh(true) }
    } finally { locked.current = false; if (alive.current) setBusy(false); onBusyChange?.(false) }
  }
  const shown = items.filter(item => (!onlyOwned || collection?.inventory[item.id] > 0) && item.name.includes(search.trim()))
  return <section className="student-collectibles" aria-label={`${username} 的藏品管理`}>
    <div className="student-collectibles-summary"><div><strong>{username} 的收藏</strong><span>{collection ? `${items.filter(item => collection.inventory[item.id] > 0).length} 种 · ${Object.values(collection.inventory).reduce((sum, count) => sum + count, 0)} 件` : '正在读取云端收藏'}</span></div><button type="button" className="sc-btn" disabled={loading || busy} onClick={load}>刷新藏品</button></div>
    <div className="student-collectibles-toolbar"><input aria-label="搜索藏品" placeholder="搜索藏品名称" value={search} onChange={e => setSearch(e.target.value)} /><label>每次调整<input type="number" aria-label="每次调整数量" min="1" max="999" step="1" value={quantity} disabled={busy} onChange={e => setQuantity(e.target.value)} />件</label><label><input type="checkbox" checked={onlyOwned} onChange={e => setOnlyOwned(e.target.checked)} />只看已拥有</label></div>
    {!validAmount && <p className="student-collectibles-error" role="alert">请输入 1–999 的整数数量。</p>}
    <p className="student-collectibles-note">点击即保存。移除最后一件会同时移出展柜、清除灯光；减少数量时，灯光降至剩余数量支持的等级。添加同款后由学生自行升级灯光，获得历史保留。</p>
    {error && <p className="student-collectibles-error" role="alert">{error}</p>}
    <p className="student-collectibles-status" role="status">{busy ? '正在保存到云端…' : notice}</p>
    {loading ? <p role="status">正在读取藏品…</p> : collection && <div className="student-collectibles-grid">{shown.map(item => {
      const count = collection.inventory[item.id] || 0
      const disabled = busy || needsRefresh || !validAmount
      return <article key={item.id} className="student-collectible" aria-label={item.name}>
        <span className="student-collectible-quality" style={{ color: qualityOf(item.quality).color }}>{qualityOf(item.quality).name}</span>
        <CollectibleArt item={item} />
        <h3>{item.name}</h3><p>已拥有 <b>{count}</b> 件 · {['无灯', '白灯', '黄灯'][collection.lights[item.id] || 0]}</p>
        <div><button type="button" aria-label={`移除${item.name}`} disabled={disabled || !count} onClick={() => adjust(item, -1)}>− 移除 {validAmount ? Math.min(amount, count) : ''}</button><button type="button" aria-label={`添加${item.name}`} disabled={disabled} onClick={() => adjust(item, 1)}>＋ 添加 {validAmount ? amount : ''}</button></div>
      </article>
    })}</div>}
    {!loading && collection && !shown.length && <p>没有符合条件的藏品。</p>}
  </section>
}

export default function StudentCollectiblesModal({ username, onClose }) {
  const [busy, setBusy] = useState(false)
  return <Modal label={`${username} 的藏品管理`} onClose={onClose} locked={busy} className="student-collectibles-overlay"><header className="student-collectibles-heading"><div><small>COLLECTION MANAGEMENT</small><h2>管理学生藏品</h2></div><button type="button" className="sc-btn" aria-label="关闭藏品管理" disabled={busy} onClick={onClose}>×</button></header><StudentCollectibles key={username} username={username} onBusyChange={setBusy} /></Modal>
}
