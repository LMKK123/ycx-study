import { useEffect, useState } from 'react'
import { getGrowth, updateGrowth, getStorageMode } from '../store/growth'
import { parsePastedWords, validateWordRows } from '../lib/wordImport'

export default function CourseAdmin() {
  const [units, setUnits] = useState([])
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const refresh = async () => setUnits((await getGrowth()).units)
  useEffect(() => { refresh().catch(e => setMessage(e.message)) }, [])
  const rows = validateWordRows(parsePastedWords(text))
  const save = async () => {
    if (busy) return
    setBusy(true); setMessage('')
    try {
      if (!name.trim() || !rows.length || rows.some(row => !row.valid)) throw new Error('请填写单元名称，并修正下方词表错误。')
      await updateGrowth(state => state.units.push({ id: crypto.randomUUID(), name: name.trim(), active: true, words: rows.map(row => ({ id: crypto.randomUUID(), spelling: row.spelling, chinese: row.chinese })) }))
      setName(''); setText(''); await refresh(); setMessage('单元已导入。今天尚未开始安排默写时会立即生效，否则从明天开始。')
    } catch (e) { setMessage(e.message) } finally { setBusy(false) }
  }
  const toggle = async id => { setBusy(true); try { await updateGrowth(state => { const unit = state.units.find(u => u.id === id); unit.active = !unit.active }); await refresh() } catch (e) { setMessage(e.message) } finally { setBusy(false) } }
  return <div className="course-admin"><h2>课内单词默写</h2><p>按课本单元导入。每天默写一个单元的全部词，优先安排有错词到期的单元；不占用 55 个认读词的名额。</p>{getStorageMode() === 'local' && <div className="notice">当前课内词表保存在本机。启用云端扩展表后可在设备间同步。</div>}<label className="field-label">单元名称<input value={name} onChange={e => setName(e.target.value)} placeholder="例如：六年级上册 · Unit 1" /></label><label className="field-label">英文和中文，每行一个<textarea rows={7} value={text} onChange={e => setText(e.target.value)} placeholder={'science 科学\nmuseum 博物馆\npost office 邮局'} /></label>{rows.length > 0 && <p>{rows.filter(r => r.valid).length} 个有效词{rows.some(r => !r.valid) && <span className="error-text"> · 第 {rows.filter(r => !r.valid).map(r => r.sourceRow).join('、')} 行有错误</span>}</p>}<button className="primary-action" disabled={busy} onClick={save}>导入这个单元</button>{message && <p role="status">{message}</p>}<div className="unit-list">{units.map(unit => <article key={unit.id}><div><b>{unit.name}</b><p>{unit.words.length} 个词</p></div><button disabled={busy} onClick={() => toggle(unit.id)}>{unit.active ? '已启用 · 点击暂停' : '已暂停 · 点击启用'}</button></article>)}</div></div>
}
