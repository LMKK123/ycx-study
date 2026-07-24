import { useState } from 'react'

// Built-in single account. Credentials are checked locally and never shown.
const ACCOUNT = { username: 'ycx', password: '123' }
const SESSION_KEY = 'study-helper-session'

export function isLoggedIn() {
  return localStorage.getItem(SESSION_KEY) === '1'
}

export function logout() {
  localStorage.removeItem(SESSION_KEY)
}

export default function Login({ onSuccess }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')

  const submit = () => {
    if (username.trim() === ACCOUNT.username && password === ACCOUNT.password) {
      localStorage.setItem(SESSION_KEY, '1')
      setErr('')
      onSuccess()
    } else {
      setErr('账号或密码不对哦，再试试～')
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
            autoComplete="off"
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

        <button className="login-btn" onClick={submit}>登 录</button>
        <p className="login-foot">🌈 每天进步一点点</p>
      </div>
    </div>
  )
}
