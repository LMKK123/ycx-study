import { useState } from 'react'
import { normalizeUsername, saveSession, saveAdminSession, verifyLogin, verifyAdminLogin, createGrowthSession, clearActiveSession, rememberAccount, getRememberedAccounts, activateRememberedAccount } from '../lib/auth'

export default function Login({ onSuccess, initialUsername = '', cloudUpgrade = false, rememberedAccounts }) {
  const [username, setUsername] = useState(initialUsername)
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [checking, setChecking] = useState(false)
  const remembered = rememberedAccounts ?? getRememberedAccounts()

  const quickSwitch = async (account) => {
    try {
      await activateRememberedAccount(account)
      window.location.reload()
    } catch (e) {
      setErr(e?.message || '切换账号失败，请重新登录。')
    }
  }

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
        // Master admin accounts enter the student management console
        // instead of a personal learning page.
        const isAdmin = await verifyAdminLogin(account, password)
        await createGrowthSession(account, password)
        await clearActiveSession()
        await rememberAccount(account, isAdmin)
        if (isAdmin) {
          await saveAdminSession(account)
        } else {
          await saveSession(account)
        }
        setErr('')
        onSuccess(account, isAdmin)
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
          <p className="login-sub">{cloudUpgrade ? '收藏云端同步已升级，请重新登录一次。本浏览器原有收藏会自动补传。' : '登录后领取今天的闯关任务'}</p>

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
          {remembered.length > 0 && <div className="login-remembered">
            <span>本机已登录账号 · 点击快捷切换</span>
            <div>{remembered.map((account) => <button type="button" key={account.username} onClick={() => quickSwitch(account.username)} disabled={checking}>
              <i>{account.username.slice(0, 1).toUpperCase()}</i>{account.username}{account.isAdmin && <small>管理员</small>}
            </button>)}</div>
          </div>}
          <p className="login-foot"><span>★</span> 勇敢出发，今天也会闪闪发光</p>
        </section>
      </main>
    </div>
  )
}
