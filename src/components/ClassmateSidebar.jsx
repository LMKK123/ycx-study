import { useState } from 'react'
import ClassmateHub from './ClassmateHub'
import Modal from './Modal'

export default function ClassmateSidebar({ username, adminUser, room, error, loading, onRefresh }) {
  const [open, setOpen] = useState(false)
  const unread = Boolean(room?.unread > 0 || room?.teacher_unread)
  return <>
    <button type="button" className="classmate-menu-button" onClick={() => setOpen(true)} aria-label={`打开同桌侧边栏${unread ? '，有未读消息' : ''}`} aria-expanded={open} aria-controls="classmate-sidebar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
      {unread && <i className="classmate-menu-dot" aria-hidden="true" />}
    </button>
    {open && <Modal label="同桌侧边栏" onClose={() => setOpen(false)} className="classmate-sidebar-overlay">
      <div id="classmate-sidebar" className="classmate-sidebar-content">
        <div className="classmate-sidebar-heading"><div><small>LEARNING TOGETHER</small><h2>同桌与消息</h2></div><button type="button" onClick={() => setOpen(false)} aria-label="关闭同桌侧边栏">×</button></div>
        <ClassmateHub username={username} adminUser={adminUser} room={room} error={error} loading={loading} onRefresh={onRefresh} />
      </div>
    </Modal>}
  </>
}
