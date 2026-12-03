import { useCallback, useEffect, useState } from 'react'
import { getStudyRoom, postStudyMessage, readStudyRoom } from '../store/classmates'
import { toStudyKey } from '../utils/date'
import Avatar from './Avatar'
import StudyProfileCard from './StudyProfileCard'

function activityState(member) {
  const done = Number(member.words_today) + Number(member.exercises_today) + Number(member.tasks_done)
  const total = Number(member.word_target) + Number(member.exercise_target) + Number(member.tasks_total)
  if (!done) return 'idle'
  return total > 0 && member.word_completed >= member.word_target && member.exercise_completed >= member.exercise_target && member.tasks_done >= member.tasks_total ? 'done' : 'partial'
}

function Roundtable({ room, username, teacher = false, password = '', onRefresh }) {
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const send = async (event) => {
    event.preventDefault()
    if (!draft.trim() || busy) return
    setBusy(true); setError('')
    try {
      await postStudyMessage(draft.trim(), teacher, teacher ? password : null)
      setDraft('')
      await onRefresh()
    } catch (e) { setError(e?.message || '留言失败') }
    finally { setBusy(false) }
  }
  return <div className="roundtable-panel">
    <div className="roundtable-head"><div><small>ROUND TABLE</small><h3>圆桌会议</h3><p>{(room.members || []).map(m => m.username).join('、')} · 老师</p></div><span>一起交流学习心得</span></div>
    <div className="roundtable-messages" aria-live="polite">
      {!room.messages?.length && <p className="roundtable-empty">还没有留言，来打个招呼吧。</p>}
      {room.messages?.map(message => <article className="roundtable-message" key={message.id}>
        <Avatar username={message.teacher ? '老师' : message.author} src={message.teacher ? null : room.members?.find(m => m.username === message.author)?.avatar} />
        <div><div className="roundtable-by">{message.teacher ? <b>老师</b> : <strong>{message.author}</strong>}<time>{new Date(message.created_at).toLocaleString('zh-CN')}</time></div><p>{message.body}</p></div>
      </article>)}
    </div>
    <form onSubmit={send} className="roundtable-compose"><label htmlFor={teacher ? 'teacher-message' : 'student-message'}>{teacher ? '老师留言' : '写一条留言'}</label><textarea id={teacher ? 'teacher-message' : 'student-message'} value={draft} maxLength={500} onChange={e => setDraft(e.target.value)} placeholder={teacher ? '给同学们留一句话…' : '和大家说说今天的学习…'} /><div><small>{draft.length}/500</small><button type="submit" disabled={!draft.trim() || busy || (teacher && !password)}>{busy ? '发送中…' : '发布留言'}</button></div>{error && <p className="room-error" role="alert">{error}</p>}</form>
  </div>
}

export default function ClassmateHub({ username, adminUser, room, error, loading, onRefresh: refresh }) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(null)
  const [readError, setReadError] = useState('')
  const [readRetry, setReadRetry] = useState(0)
  useEffect(() => {
    if (!open || adminUser || !room?.messages?.length || !(room.unread > 0 || room.teacher_unread)) return
    let alive = true
    readStudyRoom(room.messages.at(-1).id).then(() => { if (alive) { setReadError(''); refresh() } }).catch(() => { if (alive) setReadError('已读状态同步失败') })
    return () => { alive = false }
  }, [open, room?.messages?.at(-1)?.id, room?.unread, room?.teacher_unread, adminUser, refresh, readRetry])
  const classmates = (room?.members || []).filter(member => member.username !== username)
  return <section className="classmate-hub" aria-label="同桌与圆桌会议">
    <div className="classmate-heading"><div><small>LEARNING TOGETHER</small><h2>我的同桌</h2></div><span>一起坚持，每天都更进一步</span></div>
    {error && <p className="room-error" role="alert">{error} <button type="button" onClick={refresh}>重试</button></p>}
    {loading && <p className="roundtable-empty" role="status">正在读取同桌信息…</p>}
    {!loading && !error && !room?.members?.length && <p className="roundtable-empty">当前账号尚未加入同桌小组。</p>}
    {!loading && !error && room?.members?.length > 0 && !classmates.length && <p className="roundtable-empty">小组里暂时只有你，等待同桌加入。</p>}
    <div className="classmate-row">{classmates.map(member => <button type="button" className="classmate-person" key={member.username} onClick={() => setSelected(selected === member.username ? null : member.username)} aria-expanded={selected === member.username}>
      <span className="classmate-avatar-wrap"><Avatar username={member.username} src={member.avatar} /><i className={`classmate-status ${activityState(member)}`} aria-label={{ idle: '今日尚未完成', partial: '今日还有未完成', done: '今日全部完成' }[activityState(member)]} /></span>
      <strong>{member.username}</strong><small>单词 {member.words_today} · 习题 {member.exercises_today}</small>
    </button>)}</div>
    {selected && (() => { const member = classmates.find(m => m.username === selected); return member && <StudyProfileCard member={member} onClose={() => setSelected(null)} /> })()}
    {readError && <p className="room-error" role="alert">{readError} <button type="button" onClick={() => setReadRetry(value => value + 1)}>重试</button></p>}
    {room?.members?.length > 0 && <><button type="button" className={`roundtable-trigger ${room.teacher_unread ? 'teacher-unread' : room.unread ? 'has-unread' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>圆桌会议{room.unread > 0 && ` · ${Math.min(99, room.unread)} 条未读`}<span>{open ? '收起 ↑' : '查看留言 →'}</span></button>{open && <Roundtable room={room} username={username} onRefresh={refresh} />}</>}
  </section>
}

export function TeacherRoom({ username, password }) {
  const [room, setRoom] = useState(null)
  const [error, setError] = useState('')
  const [teacherPassword, setTeacherPassword] = useState('')
  const refresh = useCallback(async () => { try { setRoom(await getStudyRoom(toStudyKey())); setError('') } catch (e) { setError(e?.message || '圆桌会议暂时无法读取') } }, [username])
  useEffect(() => { refresh() }, [refresh])
  return <section className="admin-card teacher-room"><h3>以老师身份留言</h3><p>留言会显示在同桌的圆桌会议中，并以红色提醒大家。</p>{!password && <label className="teacher-password">管理员密码<input type="password" value={teacherPassword} onChange={e => setTeacherPassword(e.target.value)} autoComplete="current-password" placeholder="发送老师留言前输入密码" /></label>}{error && <p className="room-error" role="alert">{error} <button onClick={refresh}>重试</button></p>}{room?.members?.length ? <Roundtable room={room} username={username} teacher password={password || teacherPassword} onRefresh={refresh} /> : !error && <p>当前账号尚未加入圆桌会议。</p>}</section>
}
