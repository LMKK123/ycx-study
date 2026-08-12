import { useState } from 'react'
import { normalizeUsername, saveSession, verifyLogin } from '../lib/auth'
import PartyMascot from './PartyMascot'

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
      <span className="login-confetti lc-one" />
      <span className="login-confetti lc-two" />
      <span className="login-confetti lc-three" />

      <main className="login-shell">
        <section className="login-showcase">
          <div className="login-brand"><span>★</span> EGGY STUDY CLUB</div>
          <div className="login-copy">
            <span className="login-eyebrow">学习岛今日开放</span>
            <h1>蛋仔<br />学习派对</h1>
            <p>每天闯一关，成长看得见。</p>
          </div>
          <PartyMascot className="login-mascot" />
          <div className="login-cloud cloud-a" />
          <div className="login-cloud cloud-b" />
          <div className="login-perks">
            <span>⭐ 每日任务</span>
            <span>🧠 记忆复习</span>
            <span>🌱 单词闯关</span>
          </div>
        </section>

        <section className="login-card">
          <div className="login-logo">👋</div>
          <span className="login-card-kicker">WELCOME BACK</span>
          <h2 className="login-title">欢迎回来，小蛋仔！</h2>
          <p className="login-sub">登录后领取今天的闯关任务</p>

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
            {checking ? '正在进入学习岛…' : '开始今天的派对  →'}
          </button>
          <p className="login-foot"><span>★</span> 勇敢出发，今天也会闪闪发光</p>
        </section>
      </main>
    </div>
  )
}
