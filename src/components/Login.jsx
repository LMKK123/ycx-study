import { useState } from 'react'
import { normalizeUsername, saveSession, verifyLogin } from '../lib/auth'

export default function Login({ onSuccess }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [checking, setChecking] = useState(false)

  const submit = async () => {
    if (checking) return
    const account = normalizeUsername(username)
    if (!account || !password) {
      setErr('账号或密码不对哦，再试试～')
      return
    }
    setChecking(true)
    try {
      const ok = await verifyLogin(account, password)
      if (ok) {
        saveSession(account)
        setErr('')
        onSuccess(account)
      } else {
        setErr('账号或密码不对哦，再试试～')
      }
    } catch (e) {
      setErr('登录失败，请检查网络：' + (e?.message || e))
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="login-page">
      <span className="blob blob-1" />
      <span className="blob blob-2" />
      <span className="blob blob-3" />

      <div className="login-card">
        <div className="login-logo">⭐</div>
        <h1 className="login-title">学习小助手</h1>
        <p className="login-sub">登录后开始今天的打卡吧～</p>

        <div className={`login-field ${err ? 'error' : ''}`}>
          <span className="login-icon">👤</span>
          <input
            value={username}
            placeholder="请输入账号"
            autoComplete="username"
            autoCapitalize="none"
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </div>

        <div className={`login-field ${err ? 'error' : ''}`}>
          <span className="login-icon">🔒</span>
          <input
            type="password"
            value={password}
            placeholder="请输入密码"
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </div>

        {err && <div className="login-err">{err}</div>}

        <button className="login-btn" onClick={submit} disabled={checking}>
          {checking ? '登录中…' : '登 录'}
        </button>
        <p className="login-foot">🌈 每天进步一点点</p>
      </div>
    </div>
  )
}
