import { useCallback, useEffect, useMemo, useState } from 'react'
import { getTasks, addTask, deleteTask, updateTaskDetails } from '../store/tasks'
import { importWords, parseWordImport } from '../store/words'
import { WORD_AI_PROMPT, WORD_FORMAT_EXAMPLE } from '../utils/wordParse'
import { toKey, prettyDate, weekdayLabel, fromKey } from '../utils/date'
import MediaThumb from './MediaThumb'

const PASSWORD = '123'

export default function Admin({ today, onClose, onChanged }) {
  const [authed, setAuthed] = useState(false)
  const [pwd, setPwd] = useState('')
  const [err, setErr] = useState('')

  const [dateKey, setDateKey] = useState(toKey(today))
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [memoryEnabled, setMemoryEnabled] = useState(false)
  const [saving, setSaving] = useState(false)

  const [dateTasks, setDateTasks] = useState([])
  const [todayTasks, setTodayTasks] = useState([])

  const [wordText, setWordText] = useState('')
  const [wordStartDate, setWordStartDate] = useState(toKey(today))
  const [importing, setImporting] = useState(false)
  const [promptCopied, setPromptCopied] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState(null)
  const [reviewContent, setReviewContent] = useState('')
  const [savingReview, setSavingReview] = useState(false)

  const todayKey = toKey(today)
  const selDate = fromKey(dateKey)

  const refresh = useCallback(async () => {
    if (!authed) return
    try {
      const [list, tList] = await Promise.all([
        getTasks(dateKey),
        getTasks(todayKey)
      ])
      setDateTasks(list)
      setTodayTasks(tList)
    } catch (e) {
      alert('读取失败：' + (e?.message || e))
    }
  }, [authed, dateKey, todayKey])

  useEffect(() => { refresh() }, [refresh])

  const login = () => {
    if (pwd === PASSWORD) { setAuthed(true); setErr('') }
    else setErr('密码不对哦，再试试～')
  }

  const submit = async () => {
    if (!title.trim() || saving) return
    setSaving(true)
    try {
      await addTask(dateKey, { title, note, memoryEnabled })
      setTitle(''); setNote(''); setMemoryEnabled(false)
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
  const importPreview = useMemo(() => parseWordImport(wordText), [wordText])

  const doImport = async () => {
    if (!wordText.trim() || importing) return
    setImporting(true)
    try {
      const n = await importWords(wordText, wordStartDate)
      setWordText('')
      alert(`成功导入 ${n} 个单词，第一天背诵日期为 ${wordStartDate}`)
    } catch (e) {
      alert('导入失败：' + (e?.message || e))
    } finally {
      setImporting(false)
    }
  }

  const copyPrompt = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(WORD_AI_PROMPT)
      } else {
        const textarea = document.createElement('textarea')
        textarea.value = WORD_AI_PROMPT
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        textarea.remove()
      }
      setPromptCopied(true)
      window.setTimeout(() => setPromptCopied(false), 1800)
    } catch {
      alert('复制失败，请手动复制格式示例')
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
            <button className="primary-btn" onClick={login}>进入</button>
          </div>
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
                      {t.completed && t.mediaUrl ? (
                        <MediaThumb url={t.mediaUrl} mediaType={t.mediaType} size={44} />
                      ) : (
                        <div className="overview-nopic">未传</div>
                      )}
                      <div className="overview-row-text">
                        <div className="overview-row-title">
                          {t.isReview && <span className="review-tag">复习·第{t.memoryDay}天</span>}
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
                        {t.isReview && <span className="review-tag">复习·第{t.memoryDay}天</span>}
                        {t.memoryEnabled && !t.isReview && <span className="review-tag mem">记忆</span>}
                        {t.title}
                      </div>
                      {t.note && <div className="admin-row-note">{t.note}</div>}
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

            {/* Vocabulary import */}
            <div className="word-import">
              <div className="word-import-head">
                <div>
                  <strong>📖 导入背词句子</strong>
                  <span>固定格式识别</span>
                </div>
                <button className="mini-btn copy-prompt-btn" onClick={copyPrompt}>
                  {promptCopied ? '✓ 已复制' : '复制 AI 提示词'}
                </button>
              </div>
              <div className="word-import-tip">
                每张卡片固定为 EN:/CN: 两行，用 --- 分隔。同编号的英文和中文显示为同一种颜色，
                编号后的 * 表示要挖空的词或词组。
              </div>
              <label className="field-label">第一天背诵日期</label>
              <input
                type="date"
                className="date-input"
                value={wordStartDate}
                onChange={(e) => setWordStartDate(e.target.value)}
              />
              <div className="field-help">
                考试会自动安排在第 1、2、4、7、15 天；每个到期日只能完成一次。
              </div>
              <pre className="word-format-example">{WORD_FORMAT_EXAMPLE}</pre>
              <textarea
                className="word-textarea"
                value={wordText}
                placeholder={WORD_FORMAT_EXAMPLE}
                onChange={(e) => setWordText(e.target.value)}
              />
              {wordText.trim() && (
                <div className={`import-check ${importPreview.errors.length ? 'error' : 'ok'}`}>
                  {importPreview.errors.length
                    ? importPreview.errors[0]
                    : `已识别 ${importPreview.cards.length} 张卡片，将从 ${wordStartDate} 开始`}
                </div>
              )}
              <button className="primary-btn" onClick={doImport} disabled={importing}>
                {importing ? '导入中…' : '📥 导入单词'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
