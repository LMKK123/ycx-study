import { currentCollectionSeason, seasonLabel, seasonItems, seasonSlots, sortedCollection, collectionCounts } from '../lib/collectionSeasons.js'
import { canPlaceCollectible, slotQuality } from '../lib/collectionSlots.js'
import { getCollectionRoom } from '../store/classmates'
import Avatar from './Avatar'
import './CollectionSeasons.css'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { getGrowth, emptyGrowth, availableTickets, drawReward, placeCollectible, upgradeCollectible, getStorageMode, REWARDS } from '../store/growth'
import { collectionItemsForUser, collectibleOf as catalogCollectibleOf, QUALITIES, qualityOf } from '../data/collectibles'
import { getCurrentUser } from '../lib/auth'
import { useCollectionCatalog } from '../hooks/useCollectionCatalog'
import { loadCollectionCatalog } from '../store/collectionCatalog'
import CollectibleArt from './CollectibleArt'
import Modal from './Modal'
const EMPTY_SLOTS = Object.freeze({})
const Room3D = lazy(() => import('./CollectionRoom3D'))
const Preview3D = lazy(() => import('./CollectiblePreview3D'))

export default function CollectionRoom({ onClose }) {
  const catalog = useCollectionCatalog()
  const username = getCurrentUser()
  const [season, setSeason] = useState(currentCollectionSeason)
  const [currentSeason, setCurrentSeason] = useState(currentCollectionSeason)
  const [visiting, setVisiting] = useState(null)
  const [state, setState] = useState(emptyGrowth())
  const [friendsOpen, setFriendsOpen] = useState(false)
  const [friends, setFriends] = useState([])
  const [friendsError, setFriendsError] = useState('')
  const [friendsLoading, setFriendsLoading] = useState(false)
  const [phase, setPhase] = useState('lit')
  const transitionTimer = useRef(null)
  const lastCurrentSeason = useRef(currentSeason)
  const [transitionTarget, setTransitionTarget] = useState(null)
  const displayState = visiting?.collection || state
  const allItems = useMemo(() => collectionItemsForUser(visiting?.username || username, displayState.inventory), [catalog, visiting?.username, username, displayState.inventory])
  const COLLECTIBLES = seasonItems(allItems, season)
  const readOnly = !!visiting
  const transition = (nextSeason, nextVisitor = visiting) => {
    if (phase !== 'lit' || busy || spinning) return
    setModal(null); setSelected(null); setResult(null); setReel([])
    setPhase('out'); setTransitionTarget(nextSeason)
    transitionTimer.current = setTimeout(() => {
      setSeason(nextSeason); setVisiting(nextVisitor)
      setPhase('in')
      transitionTimer.current = setTimeout(() => { setPhase('lit'); setTransitionTarget(null) }, 500)
    }, 180)
  }
  const loadFriends = async () => {
    setFriendsLoading(true); setFriendsError('')
    try { const room = await getCollectionRoom(); setFriends(room?.members || []) }
    catch (error) { setFriendsError(error.message || '同桌收藏暂时无法读取') }
    finally { setFriendsLoading(false) }
  }
  useEffect(() => {
    const tick = () => { const now = currentCollectionSeason(); setCurrentSeason(now) }
    const clock = setInterval(tick, 1000)
    window.addEventListener('focus', tick)
    return () => { clearInterval(clock); clearTimeout(transitionTimer.current); window.removeEventListener('focus', tick) }
  }, [])
  useEffect(() => { if (friendsOpen) loadFriends() }, [friendsOpen])
  const collectibleOf = id => allItems.find(item => item.id === id) || catalogCollectibleOf(id, visiting?.username || username)
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(null)
  const [slot, setSlot] = useState(null)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [selectedRecord, setSelected] = useState(null)
  const selected = selectedRecord ? collectibleOf(selectedRecord.id) || selectedRecord : null
  const [busy, setBusy] = useState(false)
  const [spinning, setSpinning] = useState(false)
  const [reel, setReel] = useState([])
  const [rolling, setRolling] = useState(false)
  const [resultRecord, setResult] = useState(null)
  const result = resultRecord ? collectibleOf(resultRecord.id) || resultRecord : null
  const [error, setError] = useState('')
  const timer = useRef(null)
  const drawing = useRef(false)
  const detailBack = useRef(null)
  const inventoryGrid = useRef(null)
  const lastItem = useRef(null)
  useEffect(() => {
    if (modal !== 'warehouse' || !selected || !window.matchMedia('(max-width: 720px)').matches) return
    detailBack.current?.closest('[role="dialog"]')?.scrollTo({ top: 0 })
    detailBack.current?.focus({ preventScroll: true })
  }, [modal, selected])
  const backToInventory = () => {
    setSelected(null)
    requestAnimationFrame(() => {
      const target = lastItem.current?.isConnected ? lastItem.current : inventoryGrid.current?.querySelector('button')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    })
  }
  useEffect(() => {
    let alive = true
    const refresh = () => Promise.all([getGrowth(), loadCollectionCatalog()]).then(([next]) => { if (alive) { setState(next); setError('') } }).catch(e => { if (alive) setError(e.message) }).finally(() => { if (alive) setLoading(false) })
    refresh()
    window.addEventListener('study-growth-changed', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    return () => { alive = false; clearTimeout(timer.current); window.removeEventListener('study-growth-changed', refresh); window.removeEventListener('online', refresh); window.removeEventListener('focus', refresh) }
  }, [])
  const slots = useMemo(() => seasonSlots(displayState, season, allItems), [displayState, season, allItems])
  useEffect(() => {
    if (lastCurrentSeason.current !== currentSeason && phase === 'lit' && !busy && !spinning) {
      lastCurrentSeason.current = currentSeason
      transition(currentSeason)
    }
  }, [currentSeason, phase, busy, spinning])
  const tickets = availableTickets(state)
  const owned = COLLECTIBLES.filter(item => displayState.inventory[item.id] > 0)
  const shown = sortedCollection(COLLECTIBLES, displayState.inventory).filter(item => (filter === 'all' || filter === 'owned' ? filter === 'all' || displayState.inventory[item.id] > 0 : item.quality === filter) && item.name.includes(search))
  const openWarehouse = id => { if (phase !== 'lit') return; setSlot(id); setSelected(id == null ? null : slotsItem(id)); setError(''); setModal('warehouse') }
  const slotsItem = id => collectibleOf(slots[id]) || null
  const mutate = async fn => { if (busy || readOnly) return;setBusy(true);setError('');try {const next = await fn();setState(next.state)}catch(e){setError(e.message)}finally{setBusy(false)} }
  const draw = async () => {
    if (readOnly || season !== currentCollectionSeason() || drawing.current || !tickets.length) return
    drawing.current=true;setSpinning(true);setResult(null);setError('');setRolling(false)
    try {
      // Persist the result before the animation: reloading never spends a ticket twice.
      const next = await drawReward();setState(next.state)
      const item=collectibleOf(next.result.itemId)
      const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if(reduced){setResult(item);setSpinning(false);drawing.current=false;return}
      const sequence=Array.from({length:28},(_,i)=>COLLECTIBLES[i%COLLECTIBLES.length]);sequence.push(item)
      setReel(sequence)
      requestAnimationFrame(()=>requestAnimationFrame(()=>setRolling(true)))
      timer.current=setTimeout(()=>{setResult(item);setSpinning(false);drawing.current=false},3400)
    } catch(e) {setError(e.message);setSpinning(false);drawing.current=false}
  }
  const currentLevel = selected ? displayState.lights[selected.id] || 0 : 0
  const selectedCount = selected ? displayState.inventory[selected.id] || 0 : 0
  const upgradeReady = currentLevel < 2 && selectedCount >= currentLevel + 2
  const requiredQuality = slot == null ? null : slotQuality(slot,season)
  const placementAllowed = selected && canPlaceCollectible(slot,selected,season)
  const qualityLabel = requiredQuality ? `${qualityOf(requiredQuality).name.split(' · ')[0]}色` : ''
  const closeModal=()=>{if(!spinning && !busy)setModal(null)}
  return <div className="collection-page">
    <header className="collection-header"><button onClick={onClose}>‹ 返回学习</button><div><span>THE COLLECTION</span><strong>{visiting ? `${visiting.username} 的收藏室` : '我的收藏室'}</strong></div><button onClick={()=>openWarehouse(null)}>▦ 藏品仓库 <b>{owned.length}</b></button></header>
    <div className="collection-subhead"><div><span className="room-number">{seasonLabel(season)}</span><h1>把每一天的努力，珍藏起来。</h1></div><div><strong>{String(owned.length).padStart(2,'0')}</strong><span> / {COLLECTIBLES.length} 件已收藏</span></div></div>
    <div className="collection-social-bar"><button onClick={() => setFriendsOpen(value => !value)} aria-expanded={friendsOpen}>同桌 {friendsOpen ? '−' : '+'}</button>{visiting && <button disabled={phase !== 'lit'} onClick={() => transition(season, null)}>回到我的收藏室</button>}<span aria-live="polite">{seasonLabel(transitionTarget || season)}{readOnly ? ' · 正在做客' : ''}</span></div>
    {friendsOpen && <aside className="collection-friends" aria-label="同桌收藏列表">{friendsLoading && <span role="status">正在读取…</span>}{friendsError && <p role="alert">{friendsError} <button onClick={loadFriends}>重试</button></p>}{!friendsLoading && !friendsError && friends.filter(friend => friend.username !== username).length === 0 && <span>暂时没有同桌</span>}{friends.filter(friend => friend.username !== username).map(friend => { const counts = collectionCounts(friend.collection || {}, collectionItemsForUser(friend.username, friend.collection?.inventory), season); return <button key={friend.username} disabled={phase !== 'lit' || busy || spinning} onClick={() => transition(season, friend)} aria-label={`访问 ${friend.username} 的收藏室`}><Avatar username={friend.username} src={friend.avatar}/><span><strong>{friend.username}</strong><small>S{season} · {counts.season} 件 <i>红色 · {counts.red}</i></small></span></button> })}</aside>}
    <div className={`room-shell season-${phase}`} data-season={season} data-phase={phase}><button className="season-arrow previous" aria-label="上一赛季" disabled={season <= 1 || phase !== 'lit' || busy || spinning} onClick={() => transition(season - 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 5 12l10 7Z"/></svg></button><button className="season-arrow next" aria-label="下一赛季" disabled={season >= currentSeason || phase !== 'lit' || busy || spinning} onClick={() => transition(season + 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 10 7-10 7Z"/></svg></button><Suspense fallback={<div className="room-loading">正在点亮展厅…</div>}><Room3D season={season} slots={phase === 'out' ? EMPTY_SLOTS : slots} inventory={displayState.inventory} lights={displayState.lights} username={visiting?.username || username} darkened={phase !== 'lit'} onSlot={openWarehouse} /></Suspense><div className="room-caption"><span>私人收藏展厅 · {Object.keys(slots).length} / 48 个展位</span><span>{season >= 2 ? '格子由大到小：红 → 金 → 蓝 → 绿 → 白' : '固定正面视角 · 点击格子布置藏品'}</span></div></div>
    <details className="accessible-slots"><summary>按编号选择展位</summary><div>{Array.from({length:48},(_,i)=><button key={i} onClick={()=>openWarehouse(i)}>{String(i+1).padStart(2,'0')} · {season >= 2 ? `${qualityOf(slotQuality(i,season)).name.split(' · ')[0]}色专属 · ` : ''}{slotsItem(i)?.name || '空展位'}</button>)}</div></details>
    {error && !modal && <div className="notice error" role="alert">{error}</div>}
    <div className="collection-bottom"><div className="collection-invitation"><span className="ticket-icon">✧</span><div><h2>今日努力，值得收藏。</h2><p>单词、练习、全部任务，每项每天各获得一次机会。</p></div><button className="gold-action" disabled={loading || readOnly || season !== currentSeason || !COLLECTIBLES.length || phase !== 'lit'} onClick={()=>{setModal('draw');setResult(null);setReel([]);setError('')}}>开启收藏 <span>{tickets.length} 次机会 →</span></button></div><div className="collection-note"><span>首次收藏：无灯</span><i>→</i><span>再得同款：可升级白光</span><i>→</i><span>再得同款：可升级金光</span><button onClick={()=>setModal('rules')}>查看概率与记录 ↗</button></div></div>
    <p className="local-storage-note" role="status">{loading ? '正在读取收藏记录…' : error ? '云端暂未同步成功，原有记录会保留，请联网后重试。' : getStorageMode() === 'cloud' ? '收藏已连接云端 · 藏品、展位与灯光跟随账号保存。' : '收藏暂存在此浏览器 · 云端恢复后会自动补传。'}{(error || getStorageMode() !== 'cloud') && <button onClick={()=>{setLoading(true);getGrowth().then(next=>{setState(next);setError('')}).catch(e=>setError(e.message)).finally(()=>setLoading(false))}}>重新同步</button>}</p>
    {modal==='warehouse' && <Modal label="藏品仓库" onClose={closeModal} locked={busy} className={`warehouse-overlay ${selected ? 'has-selection' : ''}`}><header className="warehouse-heading"><div><span className="eyebrow">COLLECTION INVENTORY</span><h2>{slot==null?'藏品仓库':`布置 ${String(slot+1).padStart(2,'0')} 号展位`}</h2><p>{slot==null?'所有珍藏，都在这里。选择藏品查看或升级灯光。':requiredQuality ? `此格仅可放入${qualityLabel}藏品，已展出的藏品会移动到这里。` : '选择一件已拥有的藏品放入展柜，已展出的藏品会移动到这里。'}</p></div><button aria-label="关闭仓库" disabled={busy} onClick={closeModal}>×</button></header><div className="warehouse-toolbar"><div>{[['owned','已拥有'],['all','全部图鉴'],...QUALITIES.map(q=>[q.id,q.name.split(' · ')[0]])].map(([id,name])=><button key={id} className={filter===id?'active':''} onClick={()=>setFilter(id)}>{name}</button>)}</div><input aria-label="搜索藏品" placeholder="搜索藏品…" value={search} onChange={e=>setSearch(e.target.value)} /></div><div className="warehouse-content"><div className="inventory-grid" ref={inventoryGrid}>{shown.map(item=>{const count=displayState.inventory[item.id]||0;const level=displayState.lights[item.id]||0;const ready=count>=level+2;return <button key={item.id} className={`inventory-item ${selected?.id===item.id?'selected':''} ${!count?'unowned':''}`} style={{'--quality':qualityOf(item.quality).color}} disabled={!count} aria-label={count ? item.name : `${item.name} · 未解锁`} aria-pressed={selected?.id===item.id} onClick={event=>{lastItem.current=event.currentTarget;setSelected(item)}}><span className="quality-marker">{qualityOf(item.quality).name}</span><CollectibleArt item={item}/><strong>{item.name}</strong><span className="inventory-count">×{count}</span><div className="collection-progress" aria-label={`拥有 ${count > 0 ? '1/1' : '0/1'}，白光 ${level >= 1 ? '1/1' : '0/1'}，金光 ${level >= 2 ? '1/1' : '0/1'}`}>{['拥有','白光','金光'].map((label,index)=><span key={label} className={`stage-${index} ${(index===0 ? count>0 : level>=index) ? 'complete' : ''}`} title={label} aria-hidden="true"/>)}</div><small>{level===2?'金光 · 已满级':ready?'同款已集齐 · 可升级':level===1?'白光 · 再得一件升级':'无灯 · 再得一件升级'}</small></button>})}{!shown.length && <div className="inventory-empty"><span>◇</span><h3>这里正等待第一件珍藏。</h3><p>完成每日学习，获得免费抽奖机会。</p></div>}</div><aside className="inventory-detail">{selected?<><button className="inventory-back" ref={detailBack} disabled={busy} onClick={backToInventory}>‹ 返回藏品列表</button><Suspense fallback={<div className="collectible-preview-loading" role="status">正在加载 3D 预览…</div>}><Preview3D item={selected}/></Suspense><span style={{color:qualityOf(selected.quality).color}}>{qualityOf(selected.quality).name}</span><h3>{selected.name}</h3><p>{selected.description}</p><dl><div><dt>拥有数量</dt><dd>×{selectedCount}</dd></div><div><dt>展柜灯光</dt><dd>{['无灯','白光','金光'][currentLevel]}</dd></div></dl>{slot!=null && !readOnly && <button className="gold-action" disabled={busy||!selectedCount||!placementAllowed} onClick={()=>mutate(async()=>{const next=await placeCollectible(slot,selected.id,season);setModal(null);return next})}>{placementAllowed ? '放入此展位' : `仅可放入${qualityLabel}藏品`}</button>}<button className="upgrade-action" disabled={readOnly||busy||!upgradeReady} onClick={()=>mutate(()=>upgradeCollectible(selected.id))}>{currentLevel===2?'金光已满级':upgradeReady?`升级${currentLevel===0?'白':'黄'}灯`:'再获得 1 件同款可升级'}</button><small>灯光等级跟随藏品，移动展位不会丢失。×数量记录总获得数。</small></>:<div className="inventory-detail-empty">选择一件藏品<br/>查看它的故事与灯光</div>}{slot!=null && !readOnly && slots[slot] && <button className="text-action" disabled={busy} onClick={()=>mutate(async()=>{const next=await placeCollectible(slot,null,season);setModal(null);return next})}>移回仓库，清空此展位</button>}</aside></div>{error && <div className="notice error" role="alert">{error}</div>}</Modal>}
    {modal==='draw' && <Modal label="开启收藏" onClose={closeModal} locked={spinning} className="draw-overlay"><button className="draw-close" aria-label="关闭抽奖" disabled={spinning} onClick={closeModal}>×</button><span className="eyebrow">A LITTLE REWARD FOR YOUR DAY</span><h2>{result?'一件新的珍藏，属于你。':'下一件珍藏，会是什么？'}</h2><p>努力有回响 · 剩余 {tickets.length} 次机会</p><div className="single-reel"><div className="reel-pointer left"/><div className="reel-window">{result?<div className="reel-item result" style={{'--quality':qualityOf(result.quality).color}}><CollectibleArt item={result}/><strong>{result.name}</strong></div>:reel.length?<div className={`reel-strip ${rolling?'rolling':''}`} style={{'--roll-y':`${-(reel.length-1)*240}px`}}>{reel.map((item,n)=><div className="reel-item" key={n}><CollectibleArt item={item}/><strong>{item.name}</strong></div>)}</div>:<div className="reel-item mystery"><span>✧</span><strong>每一天，都有新发现</strong></div>}</div><div className="reel-pointer right"/></div><div className="draw-result" aria-live="polite">{result?<><b style={{color:qualityOf(result.quality).color}}>{qualityOf(result.quality).name} · {result.name}</b><p>{state.inventory[result.id]>1?'又遇见了它！同款可以用来升级展柜灯光。':'首次获得，已放入你的仓库。'}</p></>:<p>{spinning?'正在揭晓你的藏品…':'单格滚动 · 所有结果自动保存到仓库'}</p>}</div>{error && <p className="error-text" role="alert">{error}</p>}<button className="gold-action" onClick={draw} disabled={spinning||!tickets.length}>{spinning?'正在揭晓…':tickets.length?result?'再开启一次':'开启一次收藏':'今日学习后再来'}</button>{result&&<button className="text-action" onClick={()=>openWarehouse(null)}>去仓库布置藏品 →</button>}<p className="draw-fineprint">白 50% · 绿 28% · 蓝 15% · 金 6% · 红 1%<br/>免费学习奖励，无付费抽取；每天最多获得 3 次机会。</p></Modal>}
    {modal==='rules' && <Modal label="收藏概率与记录" onClose={closeModal} className="rules-overlay"><header className="warehouse-heading"><h2>收藏规则与获得记录</h2><button aria-label="关闭规则" onClick={closeModal}>×</button></header><p>五种品质独立于灯光等级。同品质内的藏品等概率获得，每次抽取独立，不设保底。</p><div className="probability-list">{QUALITIES.map(q=><div key={q.id}><span style={{color:q.color}}>{q.name}</span><b>{q.probability}%</b></div>)}</div><p>每日单词计划、每日练习、今日全部任务（包含已安排的课内默写）各奖励一次。完成以练习记录为准，不要求满分；没有安排内容的单项不发奖励。未用机会保留，不要求连续签到。</p><p>首次获得无灯。第二件同款可在仓库升级白光，第三件可升级金光。满级后重复藏品继续累计数量。每件藏品只占一个展位。</p><h3>最近获得</h3><div className="draw-history">{state.draws.slice(0,20).map(entry=><div key={entry.id}><span>{collectibleOf(entry.itemId)?.name || entry.itemId}</span><small>{entry.date} · {REWARDS.find(r=>r.id===entry.source)?.short}</small></div>)}{!state.draws.length&&<p>完成学习后，第一件珍藏将在这里留下记录。</p>}</div></Modal>}
  </div>
}
