// Master admin console: one place to see and manage every student account.
// "进入管理" switches the session to that student, after which the regular
// learning page and parent console (without the password gate) manage them.
import { useCallback, useEffect, useState } from 'react'
import { listStudents, getStudentStats, createStudent, resetStudentPassword, deleteStudent } from '../store/students'
import { prettyDate, toKey, getStudyDate } from '../utils/date'
import BatchAssign from './BatchAssign'
import AccountSwitcher from './AccountSwitcher'
import StudentCollectiblesModal from './StudentCollectibles'
import CollectionPoolAdmin from './CollectionPoolAdmin'
import Modal from './Modal'

export default function StudentConsole({ adminUser, onActAs, onStudySelf, onExit, onSwitchAccount, onAddAccount }) {
  const [students, setStudents] = useState([])
  const [stats, setStats] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [showBatch, setShowBatch] = useState(false)
  const [collectionStudent, setCollectionStudent] = useState(null)
  const [showPool, setShowPool] = useState(false)
  const [poolBusy, setPoolBusy] = useState(false)

  // New student form
  const [newName, setNewName] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [newAdminPwd, setNewAdminPwd] = useState('')
  const [creating, setCreating] = useState(false)
  const [createErr, setCreateErr] = useState('')

  // Sensitive actions (reset password / delete) re-ask for the admin password.
  const [modal, setModal] = useState(null) // { mode: 'reset'|'delete', username }
  const [modalPwd, setModalPwd] = useState('')
  const [modalNewPwd, setModalNewPwd] = useState('')
  const [modalErr, setModalErr] = useState('')
  const [modalBusy, setModalBusy] = useState(false)

  const todayKey = toKey(getStudyDate())

  const refresh = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const list = await listStudents()
      const names = list.map((student) => student.username)
      const statMap = await getStudentStats(names, todayKey)
      setStudents(list)
      setStats(statMap)
    } catch (e) {
      setLoadError('加载学生列表失败：' + (e?.message || e))
    } finally {
      setLoading(false)
    }
  }, [todayKey])

  useEffect(() => { refresh() }, [refresh])

  const submitCreate = async () => {
    if (creating || !newName.trim() || !newPwd || !newAdminPwd) return
    setCreating(true)
    setCreateErr('')
    try {
      await createStudent(adminUser, newAdminPwd, newName, newPwd)
      setNewName('')
      setNewPwd('')
      setNewAdminPwd('')
      await refresh()
    } catch (e) {
      setCreateErr(extractMessage(e))
    } finally {
      setCreating(false)
    }
  }

  const openModal = (mode, username) => {
    setModal({ mode, username })
    setModalPwd('')
    setModalNewPwd('')
    setModalErr('')
  }

  const submitModal = async () => {
    if (!modal || modalBusy || !modalPwd) return
    if (modal.mode === 'reset' && !modalNewPwd) {
      setModalErr('请输入新密码')
      return
    }
    setModalBusy(true)
    setModalErr('')
    try {
      if (modal.mode === 'reset') {
        await resetStudentPassword(adminUser, modalPwd, modal.username, modalNewPwd)
      } else {
        await deleteStudent(adminUser, modalPwd, modal.username)
      }
      setModal(null)
      await refresh()
    } catch (e) {
      setModalErr(extractMessage(e))
    } finally {
      setModalBusy(false)
    }
  }

  return (
    <div className="student-console">
      <header className="sc-header">
        <div className="sc-brand">
          <span className="sc-brand-mark">⌘</span>
          <div>
            <small>ADMIN CONSOLE</small>
            <strong>学生管理中心</strong>
          </div>
        </div>
        <div className="sc-header-right">
          <AccountSwitcher username={adminUser} onSwitchAccount={onSwitchAccount} onAddAccount={onAddAccount} />
          <span className="sc-date-chip">{prettyDate(getStudyDate())}</span>
          <button type="button" className="sc-btn" onClick={onStudySelf}>学习自己的单词和练习</button>
          <button type="button" className="sc-btn" onClick={() => setShowPool(true)}>◇ 新增奖池</button>
          <button type="button" className="sc-btn sc-btn-batch" onClick={() => setShowBatch(true)} disabled={loading || students.length === 0}>
            ⚡ 批量布置
          </button>
          <button type="button" className="sc-btn" onClick={refresh} disabled={loading}>
            {loading ? '加载中…' : '↻ 刷新'}
          </button>
          <button type="button" className="sc-btn sc-btn-exit" onClick={onExit}>退出管理</button>
        </div>
      </header>

      <p className="sc-tip">
        点击任意学生的「进入管理」，即可像登录了该学生一样查看和管理他/她的任务、单词、习题与小红花，无需知道学生密码。
      </p>

      <section className="sc-new-card">
        <div className="sc-new-copy">
          <small>NEW STUDENT</small>
          <strong>添加新学生</strong>
          <span>创建后即可登录学习，也能在这里统一管理</span>
        </div>
        <div className="sc-new-form">
          <input value={newName} placeholder="新账号（小写字母 / 数字）" autoComplete="off" onChange={(e) => setNewName(e.target.value)} />
          <input value={newPwd} placeholder="登录密码" autoComplete="new-password" onChange={(e) => setNewPwd(e.target.value)} />
          <input type="password" value={newAdminPwd} placeholder="管理员密码（确认操作）" autoComplete="current-password" onChange={(e) => setNewAdminPwd(e.target.value)} />
          <button type="button" className="primary-btn" onClick={submitCreate} disabled={creating || !newName.trim() || !newPwd || !newAdminPwd}>
            {creating ? '创建中…' : '创建学生账号 →'}
          </button>
        </div>
        {createErr && <div className="sc-err">{createErr}</div>}
      </section>

      {loadError && <div className="sc-err sc-err-block">{loadError}</div>}

      <main className="sc-grid">
        {loading ? (
          <div className="sc-empty"><div className="sc-empty-emoji">⏳</div><p>正在召集小蛋仔们…</p></div>
        ) : students.length === 0 ? (
          <div className="sc-empty"><div className="sc-empty-emoji">🐣</div><p>还没有学生账号</p><span>在上方创建第一个学生吧～</span></div>
        ) : (
          students.map((student) => {
            const stat = stats[student.username] || { total: 0, done: 0, flowerToday: false, flowerTotal: 0 }
            const percent = stat.total ? Math.round((stat.done / stat.total) * 100) : 0
            return (
              <article className="sc-card" key={student.username}>
                <div className="sc-card-top">
                  <span className="sc-avatar" aria-hidden="true">{student.username.slice(0, 1).toUpperCase()}</span>
                  <div className="sc-card-id">
                    <strong>{student.username}</strong>
                    <small>创建于 {String(student.created_at || '').slice(0, 10)}</small>
                  </div>
                  {stat.flowerToday && <span className="sc-flower-today" title="今天已获得小红花">🌺</span>}
                </div>

                <div className="sc-card-stats">
                  <div>
                    <b>{stat.total ? `${stat.done}/${stat.total}` : '—'}</b>
                    <small>今日任务</small>
                  </div>
                  <div>
                    <b>{stat.total ? `${percent}%` : '—'}</b>
                    <small>完成进度</small>
                  </div>
                  <div>
                    <b>{stat.flowerTotal}</b>
                    <small>累计红花</small>
                  </div>
                </div>
                <div className="sc-progress"><i style={{ width: `${percent}%` }} /></div>

                <div className="sc-card-actions">
                  <button type="button" className="primary-btn sc-enter-btn" onClick={() => onActAs(student.username)}>
                    进入管理 →
                  </button>
                  <button type="button" className="sc-btn" onClick={() => setCollectionStudent(student.username)}>管理藏品</button>
                  <button type="button" className="sc-btn" onClick={() => openModal('reset', student.username)}>重置密码</button>
                  <button type="button" className="sc-btn sc-btn-danger" onClick={() => openModal('delete', student.username)}>删除</button>
                </div>
              </article>
            )
          })
        )}
      </main>

      {collectionStudent && <StudentCollectiblesModal username={collectionStudent} onClose={() => setCollectionStudent(null)} />}
      {showPool && <Modal label="新增奖池" locked={poolBusy} onClose={() => setShowPool(false)} className="pool-admin-overlay"><button type="button" className="sc-btn" aria-label="关闭新增奖池" disabled={poolBusy} onClick={() => setShowPool(false)}>关闭</button><CollectionPoolAdmin onBusyChange={setPoolBusy}/></Modal>}
      {showBatch && (
        <BatchAssign
          adminUser={adminUser}
          students={students}
          onClose={() => setShowBatch(false)}
          onDone={refresh}
        />
      )}

      {modal && (
        <div className="sc-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !modalBusy && setModal(null)}>
          <div className="sc-modal" role="dialog" aria-modal="true">
            <h3>{modal.mode === 'reset' ? `重置「${modal.username}」的密码` : `删除学生「${modal.username}」`}</h3>
            {modal.mode === 'delete' && (
              <p className="sc-modal-warn">删除后该学生的任务、单词、习题和小红花记录将全部清除，且无法恢复。</p>
            )}
            {modal.mode === 'reset' && (
              <input
                type="password"
                value={modalNewPwd}
                placeholder="新密码"
                autoFocus
                onChange={(e) => setModalNewPwd(e.target.value)}
              />
            )}
            <input
              type="password"
              value={modalPwd}
              placeholder="管理员密码"
              autoFocus={modal.mode === 'delete'}
              onChange={(e) => setModalPwd(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submitModal()}
            />
            {modalErr && <div className="sc-err">{modalErr}</div>}
            <div className="sc-modal-actions">
              <button type="button" className="sc-btn" onClick={() => setModal(null)} disabled={modalBusy}>取消</button>
              <button
                type="button"
                className={`primary-btn ${modal.mode === 'delete' ? 'sc-btn-danger-solid' : ''}`}
                onClick={submitModal}
                disabled={modalBusy || !modalPwd}
              >
                {modalBusy ? '处理中…' : modal.mode === 'reset' ? '确认重置' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// CloudBase RPC errors arrive as "…message…" strings; keep them readable.
function extractMessage(e) {
  const raw = e?.message || String(e)
  return raw.replace(/^.*message:\s*/i, '').replace(/\s*hint:.*$/is, '')
}
