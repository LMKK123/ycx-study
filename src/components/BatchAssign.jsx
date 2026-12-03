// Batch publishing for the master admin: pick several students at once and
// push the same task or word list to all of them, without entering each
// account. Every write reuses the tested data layer via runAsUser, which
// transiently points getCurrentUser at each student in turn.
import { useRef, useState } from 'react'
import { addTask, uploadMediaFiles } from '../store/tasks'
import { createWordBook, importWords } from '../store/words'
import { runAsUser } from '../lib/auth'
import { parsePastedWords, parseWordFile, validateWordRows } from '../lib/wordImport'
import { toKey, fromKey, prettyDate, weekdayLabel, getStudyDate } from '../utils/date'
import MediaThumb from './MediaThumb'

// CloudBase RPC errors arrive as "…message…" strings; keep them readable.
function extractMessage(e) {
  const raw = e?.message || String(e)
  return raw.replace(/^.*message:\s*/i, '').replace(/\s*hint:.*$/is, '')
}

export default function BatchAssign({ adminUser, students, onClose, onDone }) {
  const [tab, setTab] = useState('tasks')
  const [selected, setSelected] = useState(() => new Set())

  // Task form
  const [dateKey, setDateKey] = useState(toKey(getStudyDate()))
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [memoryEnabled, setMemoryEnabled] = useState(false)
  const [taskMedia, setTaskMedia] = useState([])
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef(null)

  // Word form
  const [bookName, setBookName] = useState('')
  const [pasteText, setPasteText] = useState('')
  const [wordRows, setWordRows] = useState([]) // validated rows
  const [wordFileName, setWordFileName] = useState('粘贴导入')
  const wordFileRef = useRef(null)

  // Shared publish state
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState(null) // [{ username, ok, message }]
  const [globalErr, setGlobalErr] = useState('')

  const selectedList = students.filter((s) => selected.has(s.username))
  const allSelected = students.length > 0 && selected.size === students.length

  const toggle = (username) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(username)) next.delete(username)
      else next.add(username)
      return next
    })
  }
  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(students.map((s) => s.username)))
  }

  // ---- Task images (uploaded once, reused for every student) --------------
  const pickFiles = () => { if (!uploading) fileRef.current?.click() }
  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploading(true)
    try {
      // Public bucket + open RLS: path prefix is cosmetic, so upload under the
      // admin and share the resulting URLs across all students.
      const uploaded = await runAsUser(adminUser, () => uploadMediaFiles(`batch-${Date.now()}`, files))
      setTaskMedia((list) => [...list, ...uploaded])
    } catch (err) {
      setGlobalErr('图片上传失败：' + extractMessage(err))
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  // ---- Word parsing -------------------------------------------------------
  const applyParsed = (parsed) => {
    const validated = validateWordRows(parsed)
    setWordRows(validated)
  }
  const handlePasteChange = (value) => {
    setPasteText(value)
    setWordFileName('粘贴导入')
    applyParsed(parsePastedWords(value))
  }
  const handleWordFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const parsed = await parseWordFile(file)
      setWordFileName(file.name)
      setPasteText('')
      applyParsed(parsed)
    } catch (err) {
      setGlobalErr('读取文件失败：' + extractMessage(err))
    } finally {
      e.target.value = ''
    }
  }

  const validWordCount = wordRows.filter((r) => r.valid).length
  const dupWordCount = wordRows.filter((r) => !r.valid).length

  // ---- Publish ------------------------------------------------------------
  const canPublishTask = selected.size > 0 && title.trim() && !busy && !uploading
  const canPublishWords = selected.size > 0 && bookName.trim() && validWordCount > 0 && !busy

  const publishTasks = async () => {
    if (!canPublishTask) return
    setBusy(true)
    setGlobalErr('')
    const out = []
    for (const student of selectedList) {
      try {
        await runAsUser(student.username, () =>
          addTask(dateKey, { title, note, memoryEnabled, media: taskMedia })
        )
        out.push({ username: student.username, ok: true, message: '已发布' })
      } catch (err) {
        out.push({ username: student.username, ok: false, message: extractMessage(err) })
      }
      setResults([...out])
    }
    setBusy(false)
    if (out.every((r) => r.ok)) {
      setTitle(''); setNote(''); setMemoryEnabled(false); setTaskMedia([])
    }
    onDone?.()
  }

  const publishWords = async () => {
    if (!canPublishWords) return
    setBusy(true)
    setGlobalErr('')
    const out = []
    for (const student of selectedList) {
      try {
        const result = await runAsUser(student.username, async () => {
          const book = await createWordBook(bookName)
          return importWords(book.id, wordRows, wordFileName)
        })
        out.push({
          username: student.username,
          ok: true,
          message: `导入 ${result.imported} 个${result.skipped ? `，跳过 ${result.skipped}` : ''}`
        })
      } catch (err) {
        out.push({ username: student.username, ok: false, message: extractMessage(err) })
      }
      setResults([...out])
    }
    setBusy(false)
    onDone?.()
  }

  return (
    <div className="ba-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="ba-panel" role="dialog" aria-modal="true" aria-label="批量布置">
        <header className="ba-header">
          <div className="ba-title">
            <span className="ba-title-mark" aria-hidden="true">⚡</span>
            <div><small>BATCH ASSIGN</small><strong>批量布置</strong></div>
          </div>
          <button type="button" className="ba-close" onClick={onClose} disabled={busy}>
            <span aria-hidden="true">×</span><b>返回</b>
          </button>
        </header>

        <p className="ba-tip">
          勾选多个学生，一次填写任务或单词，即可同时发给所有选中的学生，无需逐个进入他们的账号。
        </p>

        <section className="ba-students">
          <div className="ba-students-head">
            <strong>选择学生</strong>
            <div className="ba-students-actions">
              <span className="ba-count">已选 {selected.size} / {students.length}</span>
              <button type="button" className="sc-btn" onClick={toggleAll} disabled={busy || !students.length}>
                {allSelected ? '清空' : '全选'}
              </button>
            </div>
          </div>
          {students.length === 0 ? (
            <div className="ba-empty">还没有学生账号</div>
          ) : (
            <div className="ba-student-grid">
              {students.map((s) => (
                <label key={s.username} className={`ba-chip ${selected.has(s.username) ? 'on' : ''}`}>
                  <input type="checkbox" checked={selected.has(s.username)} onChange={() => toggle(s.username)} disabled={busy} />
                  <span className="ba-chip-avatar" aria-hidden="true">{s.username.slice(0, 1).toUpperCase()}</span>
                  <span className="ba-chip-name">{s.username}</span>
                </label>
              ))}
            </div>
          )}
        </section>

        <nav className="ba-tabs">
          <button type="button" className={tab === 'tasks' ? 'active' : ''} onClick={() => { setTab('tasks'); setResults(null) }}>01 布置任务</button>
          <button type="button" className={tab === 'words' ? 'active' : ''} onClick={() => { setTab('words'); setResults(null) }}>02 发布单词</button>
        </nav>

        {globalErr && <div className="sc-err sc-err-block">{globalErr}</div>}

        <div className="ba-body">
          {tab === 'tasks' ? (
            <div className="ba-form">
              <div className="ba-form-grid">
                <label className="admin-field">
                  <span>执行日期</span>
                  <input type="date" className="date-input" value={dateKey} onChange={(e) => setDateKey(e.target.value)} />
                  <small>{prettyDate(fromKey(dateKey))} · {weekdayLabel(fromKey(dateKey))}</small>
                </label>
                <label className="admin-field admin-form-wide">
                  <span>任务标题</span>
                  <input value={title} placeholder="例如：背单词 20 个" onChange={(e) => setTitle(e.target.value)} />
                </label>
                <label className="admin-field admin-form-wide">
                  <span>任务 / 复习内容 <i>选填</i></span>
                  <input value={note} placeholder="例如：复习第 3 课错题和重点词组" onChange={(e) => setNote(e.target.value)} />
                </label>
              </div>

              <div className="admin-upload-field">
                <div><strong>任务图片 <i>选填</i></strong><small>发布后会显示在每个学生的任务卡片中</small></div>
                <div className="admin-media">
                  <MediaThumb
                    media={taskMedia}
                    size={52}
                    editable
                    onAdd={pickFiles}
                    onDelete={(index) => setTaskMedia((list) => list.filter((_, i) => i !== index))}
                  />
                  {uploading && <span className="gallery-busy">上传中…</span>}
                </div>
              </div>

              <label className={`memory-toggle ${memoryEnabled ? 'on' : ''}`}>
                <input type="checkbox" checked={memoryEnabled} onChange={(e) => setMemoryEnabled(e.target.checked)} />
                <span className="memory-toggle-icon" aria-hidden="true">↻</span>
                <span className="memory-toggle-text">开启记忆曲线<small>自动在第 1 / 2 / 4 / 7 / 15 天加入复习</small></span>
              </label>

              <button type="button" className="primary-btn ba-publish" onClick={publishTasks} disabled={!canPublishTask}>
                {busy ? '正在发布…' : `发布给 ${selected.size} 名学生 →`}
              </button>
              <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden onChange={handleFiles} />
            </div>
          ) : (
            <div className="ba-form">
              <div className="ba-form-grid">
                <label className="admin-field admin-form-wide">
                  <span>单词本名称</span>
                  <input value={bookName} placeholder="例如：Unit 3 核心词" onChange={(e) => setBookName(e.target.value)} />
                </label>
              </div>

              <p>每日新词和复习量沿用各学生在「单词管理 → 每日单词量」中设置的组数。</p>

              <label className="admin-field admin-form-wide">
                <span>粘贴词表 <i>每行「单词 中文」，或用逗号/制表符分列</i></span>
                <textarea
                  className="ba-textarea"
                  value={pasteText}
                  placeholder={'apple 苹果\nbanana 香蕉\ncat n. 猫'}
                  onChange={(e) => handlePasteChange(e.target.value)}
                />
              </label>

              <div className="ba-file-row">
                <button type="button" className="sc-btn" onClick={() => wordFileRef.current?.click()}>选择文件（.xlsx/.csv/.tsv/.txt）</button>
                <span className="ba-file-name">{wordFileName !== '粘贴导入' ? wordFileName : ''}</span>
                <input ref={wordFileRef} type="file" accept=".xlsx,.csv,.tsv,.txt" hidden onChange={handleWordFile} />
              </div>

              {wordRows.length > 0 && (
                <div className="ba-word-preview">
                  可导入 <b>{validWordCount}</b> 个单词{dupWordCount > 0 && <>，其中 <em>{dupWordCount}</em> 个重复/无效将跳过</>}。
                </div>
              )}

              <button type="button" className="primary-btn ba-publish" onClick={publishWords} disabled={!canPublishWords}>
                {busy ? '正在发布…' : `为 ${selected.size} 名学生建词书 →`}
              </button>
            </div>
          )}

          {results && (
            <div className="ba-results">
              <div className="ba-results-head">发布结果</div>
              {results.map((r) => (
                <div key={r.username} className={`ba-result-row ${r.ok ? 'ok' : 'fail'}`}>
                  <span className="ba-result-icon" aria-hidden="true">{r.ok ? '✓' : '✕'}</span>
                  <b>{r.username}</b>
                  <small>{r.message}</small>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
