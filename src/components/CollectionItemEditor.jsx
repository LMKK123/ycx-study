import { useState } from 'react'
import { QUALITIES } from '../data/collectibles'
import { currentCollectionSeason, seasonLabel } from '../lib/collectionSeasons'
import { collectionItemChanges } from '../lib/collectionItemEditing'

export default function CollectionItemEditor({ item, students, admin, busy, remoteError, onSave, onCancel }) {
  const [values, setValues] = useState(() => ({ name: item.name, description: item.description || '', quality: item.quality, season: item.season || 1, targets: item.targets || null }))
  const [error, setError] = useState('')
  const set = (key, value) => setValues(previous => ({ ...previous, [key]: value }))
  const seasons = [...new Set([...Array.from({ length: currentCollectionSeason() + 1 }, (_, i) => i + 1), Number(item.season || 1)])].sort((a,b) => a-b)
  const names = [...new Set([...students.map(student => student.username), ...(item.targets || [])])]
  const save = event => {
    event.preventDefault(); setError('')
    try { onSave(collectionItemChanges(values)) } catch (e) { setError(e.message) }
  }
  return <form className="pool-item-editor" aria-label={`编辑${item.name}`} onSubmit={save}>
    <h4>编辑藏品信息</h4>
    <div className="pool-options">
      <label className="pool-name">名称<input aria-label="编辑藏品名称" value={values.name} maxLength={80} required disabled={busy} onChange={e => set('name', e.target.value)} /></label>
      <label className="pool-name">介绍<textarea aria-label="编辑藏品介绍" value={values.description} maxLength={500} rows={3} disabled={busy} onChange={e => set('description', e.target.value)} /></label>
      <label>品质<select aria-label="编辑藏品品质" value={values.quality} disabled={busy} onChange={e => set('quality', e.target.value)}>{QUALITIES.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>
      <label>赛季<select aria-label="编辑藏品赛季" value={values.season} disabled={busy} onChange={e => set('season', Number(e.target.value))}>{seasons.map(s => <option key={s} value={s}>{seasonLabel(s)}</option>)}</select></label>
      <label>适用范围<select aria-label="编辑适用范围" value={values.targets == null ? 'all' : 'students'} disabled={busy || !admin} onChange={e => set('targets', e.target.value === 'all' ? null : (item.targets || []))}>{admin && <option value="all">所有学生</option>}<option value="students">{admin ? '选择学生' : '当前学生'}</option></select></label>
      {values.targets != null && <label>适用学生<select aria-label="编辑适用学生" multiple={!!admin} size={admin ? Math.min(4, Math.max(2, names.length)) : 1} disabled={busy || !admin} value={admin ? values.targets : values.targets[0]} onChange={e => set('targets', [...e.target.selectedOptions].map(option => option.value))}>{names.map(name => <option key={name} value={name}>{name}</option>)}</select>{admin && <small>可选择多名学生</small>}</label>}
    </div>
    <p>保存后更新该奖品的信息，已拥有数量和灯光保留。修改品质或赛季后，可在对应展位重新摆放。</p>
    {(error || remoteError) && <p className="pool-error" role="alert">{error || remoteError}</p>}
    <div className="pool-actions"><button type="button" disabled={busy} onClick={onCancel}>取消编辑</button><button type="submit" disabled={busy || !values.name.trim() || (values.targets != null && !values.targets.length)}>保存修改</button></div>
  </form>
}
