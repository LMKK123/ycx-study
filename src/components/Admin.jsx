import { useCallback, useEffect, useRef, useState } from 'react'
import { getTasks, addTask, deleteTask, updateTaskDetails, uploadMediaFiles } from '../store/tasks'
import { getFlower, awardFlower, revokeFlower } from '../store/flowers'
import { verifyLogin } from '../lib/auth'
import { toKey, prettyDate, weekdayLabel, fromKey } from '../utils/date'
import MediaThumb from './MediaThumb'
import WordAdmin from './WordAdmin'

export default function Admin({ today, username, onClose, onChanged }) {
  const [authed, setAuthed] = useState(false)
  const [pwd, setPwd] = useState('')
  const [err, setErr] = useState('')
  const [checking, setChecking] = useState(false)
  const [adminTab, setAdminTab] = useState('tasks')

  const [dateKey, setDateKey] = useState(toKey(today))
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [memoryEnabled, setMemoryEnabled] = useState(false)
  const [taskMedia, setTaskMedia] = useState([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef(null)

  const [dateTasks, setDateTasks] = useState([])
  const [todayTasks, setTodayTasks] = useState([])

  const [flowerAwarded, setFlowerAwarded] = useState(false)
  const [flowerSaving, setFlowerSaving] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState(null)
  const [reviewContent, setReviewContent] = useState('')
  const [savingReview, setSavingReview] = useState(false)

  const todayKey = toKey(today)
  const selDate = fromKey(dateKey)

  const refresh = useCallback(async () => {
    if (!authed) return
    try {
      const [list, tList, flower] = await Promise.all([
        getTasks(dateKey),
        getTasks(todayKey),
        getFlower(dateKey)
      ])
      setDateTasks(list)
      setTodayTasks(tList)
      setFlowerAwarded(flower)
    } catch (e) {
      alert('读取失败：' + (e?.message || e))
    }
  }, [authed, dateKey, todayKey])

  useEffect(() => { refresh() }, [refresh])

  const login = async () => {
    if (checking) return
    setChecking(true)
    try {
      const ok = await verifyLogin(username, pwd)
      if (ok) { setAuthed(true); setErr('') }
      else setErr('密码不对哦，再试试～')
    } catch (e) {
      setErr('验证失败，请检查网络：' + (e?.message || e))
    } finally {
      setChecking(false)
    }
  }

  const pickFiles = () => {
    if (!uploading) fileRef.current?.click()
  }

  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploading(true)
    try {
      const uploaded = await uploadMediaFiles(`new-${Date.now()}`, files)
      setTaskMedia((list) => [...list, ...uploaded])
    } catch (err) {
      alert('上传失败：' + (err?.message || err))
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const submit = async () => {
    if (!title.trim() || saving || uploading) return
    setSaving(true)
    try {
      await addTask(dateKey, { title, note, memoryEnabled, media: taskMedia })
      setTitle(''); setNote(''); setMemoryEnabled(false); setTaskMedia([])
      await refresh()
      onChanged()
    } catch (e) {
      alert('添加失败：' + (e?.message || e))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (task) => {
    try {
      await deleteTask(task)
      await refresh()
      onChanged()
    } catch (e) {
      alert('删除失败：' + (e?.message || e))
    }
  }

  const todayDone = todayTasks.filter((t) => t.completed).length

  const toggleFlower = async () => {
    if (flowerSaving) return
    setFlowerSaving(true)
    try {
      if (flowerAwarded) await revokeFlower(dateKey)
      else await awardFlower(dateKey)
      setFlowerAwarded(!flowerAwarded)
      onChanged()
    } catch (e) {
      alert('操作失败：' + (e?.message || e))
    } finally {
      setFlowerSaving(false)
    }
  }

  const startReviewEdit = (task) => {
    setEditingTaskId(task.id)
    setReviewContent(task.note || '')
  }

  const saveReviewContent = async (task) => {
    if (savingReview) return
    setSavingReview(true)
    try {
      await updateTaskDetails(task.id, { note: reviewContent })
      setEditingTaskId(null)
      await refresh()
      onChanged()
    } catch (e) {
      alert('保存失败：' + (e?.message || e))
    } finally {
      setSavingReview(false)
    }
  }

  return (
    <div className="admin-overlay">
      <div className="admin-panel">
        <div className="admin-header">
          <span>🛠️ 后台管理</span>
          <button className="mini-btn" onClick={onClose}>返回</button>
        </div>

        {!authed ? (
          <div className="admin-login">
            <p className="admin-tip">请输入管理密码</p>
            <input
              type="password"
              value={pwd}
              placeholder="密码"
              onChange={(e) => setPwd(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && login()}
            />
            {err && <div className="admin-err">{err}</div>}
            <button className="primary-btn" onClick={login} disabled={checking}>
              {checking ? '验证中…' : '进入'}
            </button>
          </div>
        ) : (
          <>
            <div className="admin-main-tabs">
              <button className={adminTab === 'tasks' ? 'active' : ''} onClick={() => setAdminTab('tasks')}>📅 任务管理</button>
              <button className={adminTab === 'words' ? 'active' : ''} onClick={() => setAdminTab('words')}>🌱 单词管理</button>
            </div>
            {adminTab === 'words' ? (
              <div className="admin-body"><WordAdmin today={today} /></div>
            ) : (
          <div className="admin-body">
            {/* Today overview */}
            <div className="today-overview">
              <div className="today-overview-head">
                <span>📅 今日完成情况</span>
                <span className="today-overview-count">{todayDone}/{todayTasks.length}</span>
              </div>
              {todayTasks.length === 0 ? (
                <div className="empty-mini">今天还没有任务～</div>
              ) : (
                <div className="today-overview-list">
                  {todayTasks.map((t) => (
                    <div className={`overview-row ${t.completed ? 'done' : ''}`} key={t.id}>
                      {t.completed && t.media?.length > 0 ? (
                        <MediaThumb media={t.media} size={44} max={2} />
                      ) : (
                        <div className="overview-nopic">未传</div>
                      )}
                      <div className="overview-row-text">
                        <div className="overview-row-title">
                          {t.isReview && (
                            <span className={`review-tag${t.kpId ? ' kp' : ''}`}>
                              {t.kpId ? '📌知识点' : '复习'}·第{t.memoryDay}天
                            </span>
                          )}
                          {t.title}
                        </div>
                        <div className={`overview-status ${t.completed ? 'ok' : ''}`}>
                          {t.completed ? '✅ 已完成' : '⏳ 未完成'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add task */}
            <label className="field-label">选择日期</label>
            <input
              type="date"
              className="date-input"
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value)}
            />
            <div className="admin-date-hint">{prettyDate(selDate)} · {weekdayLabel(selDate)}</div>

            <label className="field-label">任务标题</label>
            <input value={title} placeholder="例如：背单词 20 个" onChange={(e) => setTitle(e.target.value)} />

            <label className="field-label">任务 / 复习内容（可选）</label>
            <input
              value={note}
              placeholder="例如：复习第 3 课错题和重点词组"
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="field-help">开启记忆曲线后，也可以在每个复习日单独修改具体内容。</div>

            <label className="field-label">任务图片（可选）</label>
            <div className="admin-media">
              <MediaThumb
                media={taskMedia}
                size={56}
                editable
                onAdd={pickFiles}
                onDelete={(i) => setTaskMedia((list) => list.filter((_, idx) => idx !== i))}
              />
              {uploading && <span className="gallery-busy">上传中…</span>}
            </div>
            <div className="field-help">带图发布后，任务卡片会直接显示这些图片，打卡时还能继续添加。</div>

            <label className={`memory-toggle ${memoryEnabled ? 'on' : ''}`}>
              <input
                type="checkbox"
                checked={memoryEnabled}
                onChange={(e) => setMemoryEnabled(e.target.checked)}
              />
              <span className="memory-toggle-text">
                🧠 开启记忆曲线
                <small>自动在第 1/2/4/7/15 天加入复习</small>
              </span>
            </label>

            <button className="primary-btn" onClick={submit} disabled={saving}>
              {saving ? '添加中…' : '➕ 添加任务'}
            </button>

            <div className="admin-list-title">当天任务（{dateTasks.length}）</div>
            <div className="admin-list">
              {dateTasks.length === 0 && <div className="empty-mini">还没有任务～</div>}
              {dateTasks.map((t) => (
                <div className="admin-row-wrap" key={t.id}>
                  <div className="admin-row">
                    <div className="admin-row-text">
                      <div className="admin-row-title">
                        {t.isReview && (
                          <span className={`review-tag${t.kpId ? ' kp' : ''}`}>
                            {t.kpId ? '📌知识点' : '复习'}·第{t.memoryDay}天
                          </span>
                        )}
                        {t.memoryEnabled && !t.isReview && <span className="review-tag mem">记忆</span>}
                        {t.title}
                      </div>
                      {t.note && <div className="admin-row-note">{t.note}</div>}
                      {t.media?.length > 0 && (
                        <div className="admin-row-media">
                          <MediaThumb media={t.media} size={40} max={4} />
                        </div>
                      )}
                    </div>
                    <div className="admin-row-actions">
                      {t.isReview && (
                        <button className="mini-btn" onClick={() => startReviewEdit(t)}>
                          {t.note ? '修改内容' : '添加内容'}
                        </button>
                      )}
                      <button className="mini-btn danger" onClick={() => remove(t)}>删除</button>
                    </div>
                  </div>
                  {editingTaskId === t.id && (
                    <div className="review-content-editor">
                      <label className="field-label">这一次具体复习什么</label>
                      <textarea
                        value={reviewContent}
                        placeholder="例如：重做第 3 课第 5、8 题；复述课文第二段"
                        onChange={(e) => setReviewContent(e.target.value)}
                        autoFocus
                      />
                      <div className="inline-actions">
                        <button className="mini-btn" onClick={() => setEditingTaskId(null)}>取消</button>
                        <button
                          className="mini-btn save"
                          onClick={() => saveReviewContent(t)}
                          disabled={savingReview}
                        >
                          {savingReview ? '保存中…' : '保存内容'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Red flower award */}
            <div className="flower-panel">
              <div className="flower-panel-head">
                <div>
                  <strong>🌺 小红花</strong>
                  <span>表现好就奖励一朵，任务页右上角会显示</span>
                </div>
                <span className={`flower-state ${flowerAwarded ? 'on' : ''}`}>
                  {flowerAwarded ? '🌺 已颁发' : '未颁发'}
                </span>
              </div>
              <div className="flower-panel-date">
                {prettyDate(selDate)} · {weekdayLabel(selDate)}
              </div>
              <button
                className={`primary-btn ${flowerAwarded ? 'flower-revoke' : ''}`}
                onClick={toggleFlower}
                disabled={flowerSaving}
              >
                {flowerSaving
                  ? '保存中…'
                  : flowerAwarded ? '取消这一天的小红花' : '🌺 颁发小红花'}
              </button>
            </div>
          </div>
            )}
          </>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          multiple
          style={{ display: 'none' }}
          onChange={handleFiles}
        />
      </div>
    </div>
  )
}
