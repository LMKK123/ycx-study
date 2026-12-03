import { useEffect, useRef, useState } from 'react'
import { getRememberedAccounts } from '../lib/auth'
import { getAvatar, setAvatar } from '../store/classmates'
import Avatar from './Avatar'
import StudyProfileCard from './StudyProfileCard'

async function resizeAvatar(file) {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const context = canvas.getContext('2d')
    const side = Math.min(image.width, image.height)
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192)
    return canvas.toDataURL('image/jpeg', .82)
  } finally { URL.revokeObjectURL(url) }
}

export default function AccountSwitcher({ username, adminUser, onSwitchAccount, onAddAccount, profile, profileLoading, profileError, onRefreshProfile }) {
  const [open, setOpen] = useState(false)
  const [accounts, setAccounts] = useState([])
  const [error, setError] = useState('')
  const [avatar, setCurrentAvatar] = useState(null)
  const [savingAvatar, setSavingAvatar] = useState(false)
  const rootRef = useRef(null)
  const fileRef = useRef(null)
  const activeAccount = adminUser || username

  useEffect(() => { getAvatar().then(setCurrentAvatar).catch(() => {}) }, [activeAccount])

  const changeAvatar = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setSavingAvatar(true); setError('')
    try {
      const next = await resizeAvatar(file)
      await setAvatar(next)
      setCurrentAvatar(next)
      window.dispatchEvent(new Event('study-avatar-changed'))
    } catch (e) { setError(e?.message || '头像保存失败') }
    finally { setSavingAvatar(false) }
  }

  useEffect(() => {
    if (!open) return
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    const closeEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        rootRef.current?.querySelector('.account-chip')?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeEscape)
    }
  }, [open])

  const toggle = () => {
    if (!open) {
      setAccounts(getRememberedAccounts())
      setError('')
    }
    setOpen(!open)
  }

  const switchTo = (account) => {
    try {
      onSwitchAccount(account)
    } catch (e) {
      setAccounts(getRememberedAccounts())
      setError(e?.message || '切换账号失败，请重新登录。')
    }
  }

  const otherAccounts = accounts.filter((account) => account.username !== activeAccount)

  return <div className="account-switcher" ref={rootRef}>
    <button type="button" className="account-chip" onClick={toggle} aria-expanded={open} aria-controls="account-switcher-panel" aria-label={`当前账号 ${username}，切换账号`}>
      <Avatar username={username} src={avatar} />
      <span>{username}{adminUser && ' · 代管'}</span>
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </button>
    {open && <div className="account-switcher-panel" id="account-switcher-panel" aria-label="切换账号">
      <span className="account-switcher-title">切换账号</span>
      <div className="account-switcher-current"><Avatar username={username} src={avatar} /><span className="account-switcher-identity">{username}<small>{adminUser ? `由 ${adminUser} 代管` : '当前账号'}</small></span><b>当前</b></div>
      {onRefreshProfile && <>
        <StudyProfileCard member={profile} username={username} avatar={avatar} own />
        {profileLoading && <p className="account-switcher-empty" role="status">正在读取学习数据…</p>}
        {profileError && <p className="room-error" role="alert">{profileError} <button type="button" onClick={onRefreshProfile}>重试</button></p>}
      </>}
      {otherAccounts.length > 0 ? <div className="account-switcher-list">{otherAccounts.map((account) => <button type="button" key={account.username} onClick={() => switchTo(account.username)}>
        <i aria-hidden="true">{account.username.slice(0, 1).toUpperCase()}</i><span>{account.username}<small>{account.isAdmin ? '管理员' : '已登录 · 快捷切换'}</small></span><span aria-hidden="true">→</span>
      </button>)}</div> : <p className="account-switcher-empty">暂无其他已登录账号</p>}
      {error && <p className="account-switcher-error" role="alert">{error}</p>}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={changeAvatar} />
      <button type="button" className="account-switcher-add" disabled={savingAvatar} onClick={() => fileRef.current?.click()}>{savingAvatar ? '正在保存头像…' : '更换头像'}</button>
      <button type="button" className="account-switcher-add" onClick={onAddAccount}>＋ 登录其他账号</button>
    </div>}
  </div>
}
