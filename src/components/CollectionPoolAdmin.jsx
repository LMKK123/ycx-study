import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { QUALITIES, qualityOf, collectionPoolItems } from '../data/collectibles'
import { currentCollectionSeason, seasonLabel } from '../lib/collectionSeasons'
import { getAdminUser, getCurrentUser } from '../lib/auth'
import { listStudents } from '../store/students'
import { loadCollectionCatalog, publishCollectionItem, updateCollectionItem, deleteCollectionItem } from '../store/collectionCatalog'
import { canEditCollectionItem, canDeleteCollectionItem } from '../lib/collectionItemEditing'
import CollectibleArt from './CollectibleArt'
import CollectionItemEditor from './CollectionItemEditor'
import { useCollectionCatalog } from '../hooks/useCollectionCatalog'
import './CollectionPoolAdmin.css'
const Preview3D = lazy(() => import('./CollectiblePreview3D'))

export default function CollectionPoolAdmin({ username = '', onBusyChange }) {
  useCollectionCatalog()
  const [catalogReady, setCatalogReady] = useState(false)
  const [students, setStudents] = useState(() => getAdminUser() ? [] : [{ username: getCurrentUser() }])
  const [target, setTarget] = useState(username ? 'student' : 'all')
  const [student, setStudent] = useState(username)
  const [quality, setQuality] = useState('red')
  const [season, setSeason] = useState(currentCollectionSeason())
  const [name, setName] = useState('')
  const [description, setDescription] = useState('完成学习，抽取这件新的珍藏。')
  const [files, setFiles] = useState([])
  const [prepared, setPrepared] = useState([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const input = useRef(null), lock = useRef(false), controller = useRef(null), blobs = useRef([])
  const admin = getAdminUser()
  const actor = admin || getCurrentUser()
  const owner = useRef(actor)
  const shownCatalog = collectionPoolItems().filter(item => !item.deleted && (admin || !item.targets || item.targets.includes(actor)))
  const release = () => { blobs.current.forEach(URL.revokeObjectURL); blobs.current = [] }
  useEffect(() => {
    let alive = true
    Promise.all([admin ? listStudents() : Promise.resolve([{ username: actor }]), loadCollectionCatalog()]).then(([rows]) => { if (alive) { setStudents(rows); setCatalogReady(true) } }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false; controller.current?.abort(); release() }
  }, [])
  const select = values => {
    if (lock.current) return
    const next = Array.from(values || [])
    if (!next.length) return
    if (next.length > 10 || next.some(file => !/\.glb$/i.test(file.name) || !file.size || file.size > 50 * 1024 * 1024)) { setError('每次最多 10 个 .glb 文件，每个不超过 50 MB。'); return }
    release(); setFiles(next); setPrepared([]); setError(''); setStatus('')
    setName(next.length === 1 ? next[0].name.replace(/\.glb$/i, '').slice(0, 80) : '')
    setDescription('完成学习，抽取这件新的珍藏。')
  }
  const run = async action => {
    if (lock.current) return
    lock.current = true; setBusy(true); onBusyChange?.(true); setError('')
    try { await action() } catch (e) { if (e.name !== 'AbortError') { setError(e.message || '操作失败，请重试'); setStatus('') } }
    finally { lock.current = false; setBusy(false); onBusyChange?.(false) }
  }
  const prepare = () => run(async () => {
    const results = []
    controller.current = new AbortController()
    release(); setPrepared([])
    const { prepareCollectionGlb } = await import('../lib/collectionGlbImport')
    for (const [index, file] of files.entries()) {
      setStatus(`正在读取 ${index + 1}/${files.length}：${file.name}`)
      const result = await prepareCollectionGlb(file, controller.current.signal)
      if ((getAdminUser() || getCurrentUser()) !== owner.current) throw new Error('账号已切换，请重新打开奖池')
      const modelUrl = URL.createObjectURL(result.model), imageUrl = URL.createObjectURL(result.thumbnail)
      blobs.current.push(modelUrl, imageUrl)
      results.push({ ...result, id: `custom-${crypto.randomUUID()}`, name: file.name.replace(/\.glb$/i, '').slice(0, 80), modelUrl, imageUrl })
    }
    setPrepared(results); setStatus('模型已就绪，请查看预览并加入奖池。')
  })
  const publish = () => run(async () => {
    if ((getAdminUser() || getCurrentUser()) !== owner.current) throw new Error('账号已切换，请重新打开奖池')
    if (!admin && (target !== 'student' || student !== actor)) throw new Error('当前后台只能为本账号添加奖池')
    if (target === 'student' && !students.some(row => row.username === student)) throw new Error('请选择有效学生')
    if (prepared.length === 1 && !name.trim()) throw new Error('请输入藏品名称')
    let completed = 0
    for (const model of prepared) {
      setStatus(`正在保存 ${completed + 1}/${prepared.length}…`)
      await publishCollectionItem({ id: model.id, name: prepared.length === 1 ? name.trim() : model.name, quality, season: Number(season), targets: target === 'all' ? null : [student], description: description.trim() }, model.model, model.thumbnail)
      completed++
    }
    setStatus(`已将 ${completed} 件藏品加入${target === 'all' ? '所有学生' : student}的奖池，均为未解锁，需要抽奖获得。`)
    release(); setPrepared([]); setFiles([]); setName('')
  })
  const saveInfo = values => run(async () => {
    if ((getAdminUser() || getCurrentUser()) !== owner.current) throw new Error('账号已切换，请重新打开奖池')
    setStatus('正在保存藏品信息…')
    const saved = await updateCollectionItem(editing, values)
    setEditing(null); setStatus(`「${saved.name}」的信息已保存，原有获得记录已保留。`)
  })
  const remove = () => run(async () => {
    if ((getAdminUser() || getCurrentUser()) !== owner.current) throw new Error('账号已切换，请重新打开奖池')
    setStatus('正在从奖池删除…')
    const saved = await deleteCollectionItem(deleting)
    setDeleting(null); setStatus(`已从奖池删除「${saved.name}」，不再抽到；已获得的藏品仍保留。`)
  })
  const refresh = () => run(async () => { await loadCollectionCatalog(); setCatalogReady(true); setEditing(null); setDeleting(null); setStatus('奖池已刷新。') })
  if (!actor) return null
  return <section className="collection-pool-admin" aria-label="新增奖池藏品">
    <header><div><small>COLLECTION POOL</small><h2>拖入模型，扩充奖池</h2><p>新增后显示为未解锁，抽中才拥有。不会直接赠送藏品。</p></div><span>{shownCatalog.length} 件藏品</span></header>
    <div className={`pool-dropzone${dragging ? ' dragging' : ''}`} onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); select(e.dataTransfer.files) }}>
      <span aria-hidden="true">◇</span><strong>把 .glb 文件拖到这里</strong><p>可一次选择多个模型 · 每个最多 50 MB · 模型与贴图请放在同一个文件内</p><button type="button" disabled={busy} onClick={() => input.current?.click()}>选择模型文件</button>
      <input ref={input} type="file" accept=".glb" multiple disabled={busy} aria-label="选择奖池模型" onChange={e => { select(e.target.files); e.target.value = '' }} hidden />
    </div>
    {files.length > 0 && <ul className="pool-file-list">{files.map((file, i) => <li key={i}>{file.name}<span>{(file.size / 1024 / 1024).toFixed(1)} MB</span></li>)}</ul>}
    <div className="pool-options"><label>加入范围<select aria-label="奖池加入范围" disabled={busy || !admin} value={target} onChange={e => setTarget(e.target.value)}>{admin && <option value="all">所有学生</option>}<option value="student">{admin ? '指定学生' : `当前学生（${actor}）`}</option></select></label>
      {target === 'student' && <label>学生<select aria-label="奖池目标学生" disabled={busy} value={student} onChange={e => setStudent(e.target.value)}><option value="">请选择学生</option>{students.map(row => <option key={row.username} value={row.username}>{row.username}</option>)}</select></label>}
      <label>品质<select aria-label="奖池藏品品质" disabled={busy} value={quality} onChange={e => setQuality(e.target.value)}>{QUALITIES.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>
      <label>赛季<select aria-label="奖池藏品赛季" disabled={busy} value={season} onChange={e => setSeason(Number(e.target.value))}>{Array.from({ length: currentCollectionSeason() + 1 }, (_, i) => i + 1).map(s => <option key={s} value={s}>{seasonLabel(s)}{s === currentCollectionSeason() ? ' · 当前' : ''}</option>)}</select></label>
      {files.length === 1 && <label className="pool-name">藏品名称<input aria-label="奖池藏品名称" maxLength={80} disabled={busy} value={name} onChange={e => setName(e.target.value)} /></label>}
      {files.length > 0 && <label className="pool-name">藏品介绍<textarea aria-label="奖池藏品介绍" maxLength={500} rows={3} disabled={busy} value={description} onChange={e => setDescription(e.target.value)} /></label>}
    </div>
    {prepared.length > 0 && <div className="pool-previews">{prepared.map(item => <article key={item.id}><Suspense fallback={<p>正在加载预览…</p>}><Preview3D item={{ ...item, name: prepared.length === 1 ? name : item.name, quality, color: qualityOf(quality).color }}/></Suspense><strong>{prepared.length === 1 ? name : item.name}</strong><span>{item.triangles?.toLocaleString()} 个三角面</span></article>)}</div>}
    {error && !editing && !deleting && <p className="pool-error" role="alert">{error}</p>}<p role="status">{status}</p>
    <div className="pool-actions"><button type="button" disabled={busy || !files.length || !!prepared.length} onClick={prepare}>读取并预览</button><button type="button" disabled={busy || !prepared.length || (target === 'student' && !student) || (files.length === 1 && !name.trim())} onClick={publish}>加入奖池 · 保持未解锁</button></div>
    <p className="pool-note">同品质内等概率抽取，原有品质概率不变。{admin ? '加入所有学生也适用于以后新建的学生；指定学生的模型只加入该学生的奖池。' : `新增模型只加入 ${actor} 的奖池。使用总管理员账号可选择所有学生或其他学生。`}</p>
    <div className="pool-published"><div className="pool-published-heading"><h3>全部奖池藏品</h3><button type="button" disabled={busy} onClick={refresh}>刷新奖池</button></div><p>{admin ? '内置藏品和自定义藏品均可删除。' : '内置藏品和公共奖品由总管理员删除；你可以删除本账号专属的奖品。'}</p>{shownCatalog.map(item => <article className="pool-published-item" key={item.id} aria-label={`奖品：${item.name}`}>
      <div className="pool-published-row"><div className="pool-item-art"><CollectibleArt item={item} /></div><strong>{item.name}</strong><span>{item.builtin ? '内置' : '自定义'}</span><span style={{ color: qualityOf(item.quality).color }}>{qualityOf(item.quality).name}</span><span>{item.targets?.join('、') || '所有学生'} · S{item.season}</span>{(canEditCollectionItem(item, actor, admin) || canDeleteCollectionItem(item, actor, admin)) && <div className="pool-row-actions">{canEditCollectionItem(item, actor, admin) && <button type="button" disabled={!catalogReady || busy || !!deleting || editing?.id === item.id} aria-label={`编辑${item.name}`} onClick={() => { setEditing(item); setError(''); setStatus('') }}>编辑</button>}{canDeleteCollectionItem(item, actor, admin) && <button type="button" className="pool-delete" disabled={!catalogReady || busy || !!editing || deleting?.id === item.id} aria-label={`删除${item.name}`} onClick={() => { setDeleting(item); setError(''); setStatus('') }}>删除</button>}</div>}</div>
      {item.description && <p className="pool-item-description">{item.description}</p>}
      {editing?.id === item.id && <CollectionItemEditor key={item.id} item={editing} students={students} admin={!!admin} busy={busy} remoteError={error} onCancel={() => { setEditing(null); setError('') }} onSave={saveInfo} />}
      {deleting?.id === item.id && <div className="pool-delete-confirm" role="group" aria-label={`确认删除${item.name}`}>
        <strong>确认从奖池删除「{item.name}」？</strong><p>删除后不再抽到这件奖品。学生已经获得的藏品、数量、灯光、展位和历史记录保留。</p>
        {error && <p className="pool-error" role="alert">{error}</p>}
        <div className="pool-actions"><button type="button" autoFocus disabled={busy} onClick={() => { setDeleting(null); setError('') }}>取消删除</button><button type="button" className="pool-delete" disabled={busy} onClick={remove}>确认删除</button></div>
      </div>}
    </article>)}</div>
  </section>
}
