import { useCallback, useEffect, useRef, useState } from 'react'
import { getTasks, addTask, deleteTask, updateTaskDetails, uploadMediaFiles } from '../store/tasks'
import { getFlower, awardFlower, revokeFlower } from '../store/flowers'
import { verifyLogin, isAdminActing } from '../lib/auth'
import { toKey, prettyDate, weekdayLabel, fromKey, addDays } from '../utils/date'
import MediaThumb from './MediaThumb'
import WordAdmin from './WordAdmin'
import ExerciseAdmin from './ExerciseAdmin'
import CourseAdmin from './CourseAdmin'
import { TeacherRoom } from './ClassmateHub'
import { StudentCollectibles } from './StudentCollectibles'
import CollectionPoolAdmin from './CollectionPoolAdmin'

const ADMIN_SECTIONS = [
  { key: 'tasks', number: '01', label: '任务管理', description: '安排每日任务与奖励' },
  { key: 'words', number: '02', label: '单词管理', description: '维护词库与学习进度' },
  { key: 'exercises', number: '03', label: '习题管理', description: '导入题目与整理题库' },
  { key: 'course', number: '04', label: '课内默写', description: '课本单元与拼写计划' },
  { key: 'roundtable', number: '05', label: '圆桌会议', description: '以老师身份留言' },
  { key: 'classroom', number: '06', label: '上课练习题', description: '导入和编排课堂专用习题' },
  { key: 'collection', number: '07', label: '藏品管理', description: '给学生添加或移除藏品' },
  { key: 'pool', number: '08', label: '新增奖池', description: '拖入模型，新增未解锁藏品' }
]

export default function Admin({ today, username, onClose, onChanged, initialTab = 'tasks' }) {
  // A master admin who entered this student's page has already been
  // authenticated, so the password gate is skipped for them.
  const adminActing = isAdminActing()
  const [authed, setAuthed] = useState(adminActing)
  const [pwd, setPwd] = useState('')
  const [err, setErr] = useState('')
  const [checking, setChecking] = useState(false)
  const [adminTab, setAdminTab] = useState(initialTab)
  const [poolBusy, setPoolBusy] = useState(false)

  const [dateKey, setDateKey] = useState(toKey(today))
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [memoryEnabled, setMemoryEnabled] = useState(false)
  const [taskMedia, setTaskMedia] = useState([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef(null)

  const [dateTasks, setDateTasks] = useState([])
  const [tasksLoading, setTasksLoading] = useState(true)
  const [taskLoadError, setTaskLoadError] = useState('')
  const taskRequestRef = useRef(0)
  const selectedDateRef = useRef(dateKey)

  const [flowerAwarded, setFlowerAwarded] = useState(false)
  const [flowerSaving, setFlowerSaving] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState(null)
  const [editingField, setEditingField] = useState('title')
  const [editTitle, setEditTitle] = useState('')
  const [reviewContent, setReviewContent] = useState('')
  const [savingReview, setSavingReview] = useState(false)

  const todayKey = toKey(today)
  const selDate = fromKey(dateKey)
  const isToday = dateKey === todayKey
  const dateBusy = saving || savingReview || flowerSaving

  const selectTaskDate = (key) => {
    if (!key || key === dateKey || dateBusy) return
    selectedDateRef.current = key
    taskRequestRef.current += 1
    setDateKey(key)
    setDateTasks([])
    setTasksLoading(true)
    setTaskLoadError('')
    setEditingTaskId(null)
  }

  const refresh = useCallback(async () => {
    if (!authed || selectedDateRef.current !== dateKey) return
    const request = ++taskRequestRef.current
    setTasksLoading(true)
    setTaskLoadError('')
    try {
      const [list, flower] = await Promise.all([
        getTasks(dateKey),
        getFlower(dateKey)
      ])
      if (request !== taskRequestRef.current) return
      setDateTasks(list)
      setFlowerAwarded(flower)
    } catch (e) {
      if (request === taskRequestRef.current) setTaskLoadError('读取失败：' + (e?.message || e))
    } finally {
      if (request === taskRequestRef.current) setTasksLoading(false)
    }
  }, [authed, dateKey])

  useEffect(() => {
    refresh()
    return () => { taskRequestRef.current += 1 }
  }, [refresh])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    const closeOnEscape = (event) => event.key === 'Escape' && !poolBusy && onClose()
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [onClose, poolBusy])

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

  const dateDone = dateTasks.filter((t) => t.completed).length
  const datePercent = dateTasks.length ? Math.round((dateDone / dateTasks.length) * 100) : 0
  const activeSection = ADMIN_SECTIONS.find((section) => section.key === adminTab) || ADMIN_SECTIONS[0]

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

  const startTaskEdit = (task, field) => {
    setEditingTaskId(task.id)
    setEditingField(field)
    setEditTitle(task.title)
    setReviewContent(task.note || '')
  }

  const saveTaskEdit = async (task) => {
    if (savingReview || (editingField === 'title' && !editTitle.trim())) return
    setSavingReview(true)
    try {
      await updateTaskDetails(task.id, editingField === 'title' ? { title: editTitle } : { note: reviewContent })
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
    <div
      className={`admin-overlay${authed ? ' workspace-open' : ''}`}
      onMouseDown={(event) => event.target === event.currentTarget && !poolBusy && onClose()}
    >
      <div className={`admin-panel${authed ? ' admin-panel-authed' : ' admin-panel-locked'}`} role="dialog" aria-modal="true" aria-label="家长管理台">
        <header className="admin-header">
          <div className="admin-title-block">
            <span className="admin-title-mark" aria-hidden="true">⌘</span>
            <div>
              <small>EGGY PARENT CONSOLE</small>
              <strong>家长管理台</strong>
            </div>
          </div>
          <div className="admin-header-actions">
            {authed && <button type="button" className="mini-btn" disabled={poolBusy} onClick={() => setAdminTab('collection')}>管理藏品</button>}
            {authed && <button type="button" className="mini-btn" disabled={poolBusy} onClick={() => setAdminTab('pool')}>新增奖池</button>}
            {authed && (
              <span className="admin-account">
                <i aria-hidden="true">●</i>
                {username}
                {adminActing && <em className="admin-acting-chip" title="管理员无需学生密码即可管理">管理员模式</em>}
              </span>
            )}
            <button type="button" className="admin-close" disabled={poolBusy} onClick={onClose} aria-label="关闭家长管理台">
              <span aria-hidden="true">×</span><b>返回学习页</b>
            </button>
          </div>
        </header>

        {!authed ? (
          <div className="admin-login-shell">
            <div className="admin-login-visual" aria-hidden="true">
              <span className="admin-lock-orbit orbit-a" />
              <span className="admin-lock-orbit orbit-b" />
              <div className="admin-lock-badge"><span>◆</span></div>
              <strong>专属管理空间</strong>
              <p>任务、词库、习题与奖励都集中在这里。</p>
            </div>
            <div className="admin-login">
              <span className="admin-login-kicker">PARENT ACCESS</span>
              <h2>验证管理身份</h2>
              <p className="admin-tip">使用当前账号的管理密码进入</p>
              <label className="admin-password-field">
                <span aria-hidden="true">⌁</span>
                <input
                  type="password"
                  value={pwd}
                  placeholder="请输入管理密码"
                  aria-label="管理密码"
                  autoFocus
                  onChange={(e) => setPwd(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && login()}
                />
              </label>
              {err && <div className="admin-err">{err}</div>}
              <button type="button" className="primary-btn admin-login-submit" onClick={login} disabled={checking || !pwd}>
                {checking ? '正在验证…' : '进入管理台 →'}
              </button>
              <small className="admin-login-foot">按 Esc 可随时返回学习页</small>
            </div>
          </div>
        ) : (
          <div className="admin-workspace">
            <aside className="admin-sidebar">
              <div className="admin-sidebar-intro">
                <span>CONTROL CENTER</span>
                <strong>今天想管理什么？</strong>
              </div>
              <nav className="admin-main-tabs" aria-label="后台功能">
                  {ADMIN_SECTIONS.filter(section => !section.adminOnly || adminActing).map((section) => (
                  <button
                    type="button"
                    key={section.key}
                    disabled={poolBusy}
                    className={adminTab === section.key ? 'active' : ''}
                    onClick={() => setAdminTab(section.key)}
                  >
                    <span className="admin-tab-number">{section.number}</span>
                    <span className="admin-tab-copy"><strong>{section.label}</strong><small>{section.description}</small></span>
                    <i aria-hidden="true">›</i>
                  </button>
                ))}
              </nav>
              <div className="admin-sidebar-note">
                <span aria-hidden="true">✦</span>
                <p><strong>小提示</strong>所有修改会同步到孩子的学习页。</p>
              </div>
            </aside>

            <main className="admin-content">
              <div className="admin-content-head">
                <div>
                  <span>{activeSection.number} / MANAGEMENT</span>
                  <h2>{activeSection.label}</h2>
                  <p>{activeSection.description}</p>
                </div>
                <span className="admin-content-date">{prettyDate(today)} · {weekdayLabel(today)}</span>
              </div>

              {adminTab === 'pool' ? (
                <div className="admin-body"><CollectionPoolAdmin username={username} onBusyChange={setPoolBusy} /></div>
              ) : adminTab === 'collection' ? (
                <div className="admin-body"><StudentCollectibles key={username} username={username} /></div>
              ) : adminTab === 'roundtable' ? (
                <div className="admin-body"><TeacherRoom username={username} password={pwd} /></div>
              ) : adminTab === 'course' ? (
                <div className="admin-body"><CourseAdmin /></div>
              ) : adminTab === 'words' ? (
                <div className="admin-body"><WordAdmin today={today} onChanged={onChanged} /></div>
              ) : adminTab === 'exercises' ? (
                <div className="admin-body"><ExerciseAdmin key="daily" dateKey={toKey(today)} onChanged={onChanged} /></div>
              ) : adminTab === 'classroom' ? (
                <div className="admin-body"><ExerciseAdmin key="classroom" scope="classroom" dateKey={toKey(today)} onChanged={onChanged} /></div>
              ) : (
                <div className="admin-body admin-task-body">
                  <div className="admin-task-date-bar">
                    <div className="admin-task-date-copy"><strong>任务日期</strong><small>切换日期查看往日完成情况</small></div>
                    <div className="admin-task-date-controls">
                      <button type="button" className="mini-btn" aria-label="前一天" onClick={() => selectTaskDate(toKey(addDays(selDate, -1)))} disabled={dateBusy}>‹ 前一天</button>
                      <input type="date" aria-label="任务日期" value={dateKey} onChange={(e) => selectTaskDate(e.target.value)} disabled={dateBusy} />
                      <button type="button" className="mini-btn" aria-label="后一天" onClick={() => selectTaskDate(toKey(addDays(selDate, 1)))} disabled={dateBusy}>后一天 ›</button>
                      <button type="button" className="mini-btn" onClick={() => selectTaskDate(todayKey)} disabled={isToday || dateBusy}>回到今天</button>
                    </div>
                  </div>
                  {taskLoadError && <div className="admin-task-load-error" role="alert"><span>{taskLoadError}</span><button type="button" className="mini-btn" onClick={refresh}>重新读取</button></div>}
                  <div className="admin-task-layout">
                    <div className="admin-task-column">
                      <section className="admin-card today-overview">
                        <div className="today-overview-head">
                          <div><small>{isToday ? 'TODAY' : 'DAILY RECORD'}</small><span>{isToday ? '今日完成情况' : `${prettyDate(selDate)}完成情况`}</span></div>
                          <span className="today-overview-count">{tasksLoading || taskLoadError ? '—' : `${dateDone}/${dateTasks.length}`}</span>
                        </div>
                        <div className="admin-progress-track"><i style={{ width: `${tasksLoading || taskLoadError ? 0 : datePercent}%` }} /></div>
                        {tasksLoading ? <div className="empty-mini" role="status">正在读取任务…</div> : taskLoadError ? <div className="empty-mini">任务记录读取失败，请重试</div> : dateTasks.length === 0 ? (
                          <div className="empty-mini">{isToday ? '今天' : '这一天'}还没有任务</div>
                        ) : (
                          <div className="today-overview-list">
                            {dateTasks.map((task) => (
                              <div className={`overview-row ${task.completed ? 'done' : ''}`} key={task.id}>
                                {task.completed && task.media?.length > 0 ? (
                                  <MediaThumb media={task.media} size={42} max={2} />
                                ) : (
                                  <div className="overview-nopic">{task.completed ? '✓' : '·'}</div>
                                )}
                                <div className="overview-row-text">
                                  <div className="overview-row-title">
                                    {task.isReview && (
                                      <span className={`review-tag${task.kpId ? ' kp' : ''}`}>
                                        {task.kpId ? '知识点' : '复习'} · 第{task.memoryDay}天
                                      </span>
                                    )}
                                    {task.title}
                                  </div>
                                  <div className={`overview-status ${task.completed ? 'ok' : ''}`}>
                                    {task.completed ? '已完成' : dateKey < todayKey ? '未完成' : '等待完成'}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>

                      <section className="admin-card admin-compose-card">
                        <div className="admin-card-heading">
                          <div><small>NEW PLAN</small><h3>布置学习任务</h3></div>
                          <span>{prettyDate(selDate)}</span>
                        </div>
                        <div className="admin-form-grid">
                          <label className="admin-field">
                            <span>执行日期</span>
                            <input type="date" className="date-input" value={dateKey} onChange={(e) => selectTaskDate(e.target.value)} disabled={dateBusy} />
                            <small>{weekdayLabel(selDate)}</small>
                          </label>
                          <label className="admin-field admin-form-wide">
                            <span>任务标题</span>
                            <input value={title} placeholder="例如：背单词 20 个" onChange={(e) => setTitle(e.target.value)} />
                          </label>
                          <label className="admin-field admin-form-wide">
                            <span>任务 / 复习内容 <i>选填</i></span>
                            <input value={note} placeholder="例如：复习第 3 课错题和重点词组" onChange={(e) => setNote(e.target.value)} />
                            <small>开启记忆曲线后，可在每个复习日单独修改。</small>
                          </label>
                        </div>

                        <div className="admin-upload-field">
                          <div><strong>任务图片 <i>选填</i></strong><small>发布后会显示在任务卡片中</small></div>
                          <div className="admin-media">
                            <MediaThumb
                              media={taskMedia}
                              size={52}
                              editable
                              onAdd={pickFiles}
                              onDelete={(index) => setTaskMedia((list) => list.filter((_, itemIndex) => itemIndex !== index))}
                            />
                            {uploading && <span className="gallery-busy">上传中…</span>}
                          </div>
                        </div>

                        <label className={`memory-toggle ${memoryEnabled ? 'on' : ''}`}>
                          <input type="checkbox" checked={memoryEnabled} onChange={(e) => setMemoryEnabled(e.target.checked)} />
                          <span className="memory-toggle-icon" aria-hidden="true">↻</span>
                          <span className="memory-toggle-text">开启记忆曲线<small>自动在第 1 / 2 / 4 / 7 / 15 天加入复习</small></span>
                        </label>

                        <button type="button" className="primary-btn admin-add-task" onClick={submit} disabled={saving || uploading || !title.trim()}>
                          {saving ? '正在添加…' : '添加到任务清单 →'}
                        </button>
                      </section>
                    </div>

                    <div className="admin-task-column admin-task-column-wide">
                      <section className="admin-card admin-task-list-card">
                        <div className="admin-card-heading">
                          <div><small>DAILY QUEUE</small><h3>当天任务</h3><small>{prettyDate(selDate)} · {weekdayLabel(selDate)}</small></div>
                          <span>{tasksLoading || taskLoadError ? '—' : `${dateTasks.length} 项`}</span>
                        </div>
                        <div className="admin-list">
                          {tasksLoading ? <div className="empty-mini" role="status">正在读取任务…</div> : taskLoadError ? <div className="empty-mini">任务清单读取失败，请重试</div> : dateTasks.length === 0 && <div className="admin-list-empty"><span>＋</span><strong>这一天还没有任务</strong><small>从左侧创建第一项学习计划</small></div>}
                          {!tasksLoading && !taskLoadError && dateTasks.map((task, index) => (
                            <div className="admin-row-wrap" key={task.id}>
                              <div className="admin-row">
                                <span className="admin-row-index">{String(index + 1).padStart(2, '0')}</span>
                                <div className="admin-row-text">
                                  <div className="admin-row-title">
                                    {task.isReview && <span className={`review-tag${task.kpId ? ' kp' : ''}`}>{task.kpId ? '知识点' : '复习'} · 第{task.memoryDay}天</span>}
                                    {task.memoryEnabled && !task.isReview && <span className="review-tag mem">记忆</span>}
                                    {task.title}
                                  </div>
                                  {task.note && <div className="admin-row-note">{task.note}</div>}
                                  {task.media?.length > 0 && <div className="admin-row-media"><MediaThumb media={task.media} size={38} max={4} /></div>}
                                </div>
                                <div className="admin-row-actions">
                                  <button type="button" className="mini-btn" onClick={() => startTaskEdit(task, 'title')} disabled={savingReview}>编辑名称</button>
                                  {task.isReview && <button type="button" className="mini-btn" onClick={() => startTaskEdit(task, 'note')} disabled={savingReview}>{task.note ? '修改内容' : '添加内容'}</button>}
                                  <button type="button" className="mini-btn danger" onClick={() => remove(task)} disabled={savingReview}>删除</button>
                                </div>
                              </div>
                              {editingTaskId === task.id && (
                                <form className="review-content-editor" onSubmit={(event) => { event.preventDefault(); saveTaskEdit(task) }}>
                                  {editingField === 'title' ? (
                                    <label className="admin-field"><span>任务名称</span><input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} autoFocus disabled={savingReview} required /></label>
                                  ) : (
                                    <label className="admin-field"><span>这一次具体复习什么</span><textarea value={reviewContent} placeholder="例如：重做第 3 课第 5、8 题；复述课文第二段" onChange={(e) => setReviewContent(e.target.value)} autoFocus disabled={savingReview} /></label>
                                  )}
                                  <div className="inline-actions">
                                    <button type="button" className="mini-btn" onClick={() => setEditingTaskId(null)} disabled={savingReview}>取消</button>
                                    <button type="submit" className="mini-btn save" disabled={savingReview || (editingField === 'title' && !editTitle.trim())}>{savingReview ? '保存中…' : editingField === 'title' ? '保存名称' : '保存内容'}</button>
                                  </div>
                                </form>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>

                      <section className="flower-panel">
                        <div className="flower-panel-symbol" aria-hidden="true">✿</div>
                        <div className="flower-panel-copy">
                          <div className="flower-panel-head">
                            <div><strong>{isToday ? '今日' : '当天'}小红花</strong><span>奖励会同步显示在孩子的任务页</span></div>
                            <span className={`flower-state ${flowerAwarded ? 'on' : ''}`}>{tasksLoading || taskLoadError ? '—' : flowerAwarded ? '已颁发' : '待颁发'}</span>
                          </div>
                          <div className="flower-panel-date">{prettyDate(selDate)} · {weekdayLabel(selDate)}</div>
                        </div>
                        <button type="button" className={`primary-btn ${flowerAwarded ? 'flower-revoke' : ''}`} onClick={toggleFlower} disabled={flowerSaving || tasksLoading || !!taskLoadError}>
                          {flowerSaving ? '保存中…' : flowerAwarded ? '取消奖励' : '颁发小红花'}
                        </button>
                      </section>
                    </div>
                  </div>
                </div>
              )}
            </main>
          </div>
        )}

        <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden onChange={handleFiles} />
      </div>
    </div>
  )
}
