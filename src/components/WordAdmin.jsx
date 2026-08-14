import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createWordBook,
  deleteWord,
  deleteWordBook,
  getBookWords,
  getWordAdminSummary,
  getWordBooks,
  importWords,
  resetWordProgress,
  updateWord,
  updateWordBook
} from '../store/words'
import { parsePastedWords, parseWordFile, validateWordRows } from '../lib/wordImport'
import { prepareWordAudio } from '../lib/ttsAudio'
import { getStudyDate, toKey } from '../utils/date'
import WordSpeaker from './WordSpeaker'

function WordEditRow({ word, onSaved, onDeleted }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(word)

  const save = async () => {
    if (!draft.spelling.trim() || !draft.chinese.trim()) return
    setBusy(true)
    try {
      await updateWord(word.id, draft)
      setEditing(false)
      await onSaved()
    } catch (error) {
      alert('保存失败：' + (error?.message || error))
    } finally { setBusy(false) }
  }

  const remove = async () => {
    if (!window.confirm(`确定删除单词“${word.spelling}”吗？学习记录也会一起删除。`)) return
    setBusy(true)
    try { await deleteWord(word.id); await onDeleted() } finally { setBusy(false) }
  }

  if (editing) {
    return (
      <div className="word-admin-edit">
        <div className="word-edit-grid">
          <input value={draft.spelling} placeholder="英文" onChange={(e) => setDraft({ ...draft, spelling: e.target.value })} />
          <input value={draft.chinese} placeholder="中文" onChange={(e) => setDraft({ ...draft, chinese: e.target.value })} />
          <input value={draft.partOfSpeech} placeholder="词性" onChange={(e) => setDraft({ ...draft, partOfSpeech: e.target.value })} />
          <input value={draft.phonetic} placeholder="音标" onChange={(e) => setDraft({ ...draft, phonetic: e.target.value })} />
          <input className="wide" value={draft.audioUrl} placeholder="发音地址（可空）" onChange={(e) => setDraft({ ...draft, audioUrl: e.target.value })} />
          <input className="wide" value={draft.tags} placeholder="标签（可空）" onChange={(e) => setDraft({ ...draft, tags: e.target.value })} />
        </div>
        <div className="inline-actions">
          <button className="mini-btn" onClick={() => { setDraft(word); setEditing(false) }}>取消</button>
          <button className="mini-btn save" disabled={busy} onClick={save}>{busy ? '保存中…' : '保存'}</button>
        </div>
      </div>
    )
  }

  return (
    <div className={`word-admin-row${word.active ? '' : ' paused'}`}>
      <WordSpeaker word={word} compact />
      <div className="word-admin-row-main">
        <div><strong>{word.spelling}</strong><span>{word.phonetic || '无音标'}</span></div>
        <p>{word.partOfSpeech && <i>{word.partOfSpeech}</i>}{word.chinese}</p>
      </div>
      <div className="word-admin-row-actions">
        <button className="mini-btn" onClick={() => setEditing(true)}>编辑</button>
        <button
          className="mini-btn"
          disabled={busy}
          onClick={async () => { setBusy(true); await updateWord(word.id, { active: !word.active }); await onSaved(); setBusy(false) }}
        >{word.active ? '暂停' : '启用'}</button>
        <button className="mini-btn danger" disabled={busy} onClick={remove}>删除</button>
      </div>
    </div>
  )
}

export default function WordAdmin({ today = getStudyDate() }) {
  const [tab, setTab] = useState('books')
  const [books, setBooks] = useState([])
  const [selectedBookId, setSelectedBookId] = useState('')
  const [words, setWords] = useState([])
  const [summary, setSummary] = useState(null)
  const [newBookName, setNewBookName] = useState('')
  const [newBookLimit, setNewBookLimit] = useState(10)
  const [paste, setPaste] = useState('')
  const [preview, setPreview] = useState([])
  const [sourceName, setSourceName] = useState('粘贴导入')
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [audioProgress, setAudioProgress] = useState(null)
  const fileRef = useRef(null)

  const selectedBook = books.find((book) => book.id === selectedBookId)

  const loadWords = useCallback(async (bookId) => {
    if (!bookId) { setWords([]); return [] }
    const list = await getBookWords(bookId)
    setWords(list)
    return list
  }, [])

  const refresh = useCallback(async (keepBookId = selectedBookId) => {
    setLoading(true)
    setError('')
    try {
      const [bookList, stats] = await Promise.all([
        getWordBooks(),
        getWordAdminSummary(toKey(today))
      ])
      setBooks(bookList)
      setSummary(stats)
      const nextBookId = bookList.some((book) => book.id === keepBookId) ? keepBookId : bookList[0]?.id || ''
      setSelectedBookId(nextBookId)
      await loadWords(nextBookId)
    } catch (err) {
      setError(err?.message || String(err))
    } finally { setLoading(false) }
  }, [loadWords, selectedBookId, today])

  useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const chooseBook = async (bookId) => {
    setSelectedBookId(bookId)
    setPreview([])
    try { await loadWords(bookId) } catch (err) { setError(err?.message || String(err)) }
  }

  const addBook = async () => {
    if (!newBookName.trim() || busy) return
    setBusy(true)
    try {
      const created = await createWordBook(newBookName, newBookLimit)
      setNewBookName('')
      await refresh(created.id)
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const removeBook = async () => {
    if (!selectedBook || !window.confirm(`确定删除单词本“${selectedBook.name}”吗？其中的单词和学习记录都会删除。`)) return
    setBusy(true)
    try { await deleteWordBook(selectedBook.id); await refresh('') } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const makePreview = (rows, name = '粘贴导入') => {
    setSourceName(name)
    setPreview(validateWordRows(rows, words))
    setTab('import')
  }

  const readFile = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    setBusy(true)
    try { makePreview(await parseWordFile(file), file.name) } catch (err) { setError(err?.message || String(err)) } finally {
      setBusy(false)
      event.target.value = ''
    }
  }

  const confirmImport = async () => {
    const valid = preview.filter((row) => row.valid)
    if (!selectedBookId || !valid.length || busy) return
    setBusy(true)
    setAudioProgress(null)
    try {
      const result = await importWords(selectedBookId, valid, sourceName)
      const audio = await prepareWordAudio(valid.map((row) => row.spelling), setAudioProgress)
      const audioStatus = audio.failed
        ? `发音文件：新生成 ${audio.created} 个，已存在 ${audio.cached} 个，失败 ${audio.failed} 个。`
        : `发音文件：新生成 ${audio.created} 个，已存在 ${audio.cached} 个。`
      alert(`导入完成：成功 ${result.imported} 个，跳过 ${result.skipped} 个。\n${audioStatus}`)
      setPreview([])
      setPaste('')
      await refresh(selectedBookId)
      setTab('books')
    } catch (err) { setError(err?.message || String(err)) } finally {
      setAudioProgress(null)
      setBusy(false)
    }
  }

  const filteredWords = useMemo(() => {
    const key = filter.trim().toLowerCase()
    if (!key) return words
    return words.filter((word) => [word.spelling, word.chinese, word.tags].some((value) => String(value || '').toLowerCase().includes(key)))
  }, [filter, words])

  const validCount = preview.filter((row) => row.valid).length

  if (loading && !books.length && !error) return <div className="word-admin-loading">正在加载单词管理…</div>

  return (
    <div className="word-admin">
      <div className="word-admin-summary">
        <div><strong>{summary?.totalWords || 0}</strong><span>全部单词</span></div>
        <div><strong>{summary?.learnedWords || 0}</strong><span>已经学习</span></div>
        <div><strong>{summary?.dueToday || 0}</strong><span>今日到期</span></div>
        <div><strong>{summary?.accuracyToday == null ? '—' : `${summary.accuracyToday}%`}</strong><span>今日正确</span></div>
      </div>

      {error && <div className="word-error">{error}</div>}

      <div className="word-admin-tabs">
        <button className={tab === 'books' ? 'active' : ''} onClick={() => setTab('books')}>单词本</button>
        <button className={tab === 'import' ? 'active' : ''} onClick={() => setTab('import')}>批量导入</button>
        <button className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>学习情况</button>
      </div>

      {tab === 'books' && (
        <>
          <section className="word-admin-section">
            <h3>新建单词本</h3>
            <div className="word-book-create">
              <input value={newBookName} placeholder="例如：暑假 Day 04" onChange={(e) => setNewBookName(e.target.value)} />
              <label>每天 <input type="number" min="1" max="100" value={newBookLimit} onChange={(e) => setNewBookLimit(e.target.value)} /> 个</label>
              <button className="primary-btn" disabled={busy || !newBookName.trim()} onClick={addBook}>新建</button>
            </div>
          </section>

          {books.length === 0 ? (
            <div className="word-admin-empty">先新建一个单词本，再导入单词。</div>
          ) : (
            <>
              <div className="word-book-chips">
                {books.map((book) => (
                  <button key={book.id} className={book.id === selectedBookId ? 'active' : ''} onClick={() => chooseBook(book.id)}>
                    <strong>{book.name}</strong><span>{book.wordCount} 个</span>
                  </button>
                ))}
              </div>

              {selectedBook && (
                <section className="word-admin-section book-settings">
                  <div>
                    <h3>{selectedBook.name}</h3>
                    <span>每天安排新词</span>
                  </div>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={selectedBook.dailyNewLimit}
                    onChange={(e) => setBooks((list) => list.map((book) => book.id === selectedBook.id ? { ...book, dailyNewLimit: e.target.value } : book))}
                    onBlur={async (e) => { await updateWordBook(selectedBook.id, { dailyNewLimit: e.target.value }); await refresh(selectedBook.id) }}
                  />
                  <button className="mini-btn danger" onClick={removeBook}>删除单词本</button>
                </section>
              )}

              <div className="word-list-tools">
                <input value={filter} placeholder="搜索英文、中文或标签" onChange={(e) => setFilter(e.target.value)} />
                <button className="mini-btn" onClick={() => setTab('import')}>＋ 导入单词</button>
              </div>
              <div className="word-admin-list">
                {filteredWords.length === 0 && <div className="word-admin-empty">这个单词本还没有单词。</div>}
                {filteredWords.map((word) => (
                  <WordEditRow key={word.id} word={word} onSaved={() => refresh(selectedBookId)} onDeleted={() => refresh(selectedBookId)} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {tab === 'import' && (
        <section className="word-admin-section import-section">
          <h3>导入到哪个单词本</h3>
          {books.length === 0 ? (
            <div className="word-admin-empty">请先到“单词本”页新建单词本。</div>
          ) : (
            <>
              <select value={selectedBookId} onChange={(e) => chooseBook(e.target.value)}>
                {books.map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
              </select>
              <div className="import-methods">
                <button onClick={() => fileRef.current?.click()} disabled={busy}>📄 选择 Excel / CSV</button>
                <input ref={fileRef} type="file" accept=".xlsx,.csv,.tsv,.txt" hidden onChange={readFile} />
              </div>
              <div className="import-divider"><span>或者直接粘贴</span></div>
              <textarea
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder={'英文\t中文\t词性\t音标\npretty\t漂亮的\tadj.\t/ˈprɪti/'}
              />
              <button className="mini-btn" disabled={!paste.trim()} onClick={() => makePreview(parsePastedWords(paste))}>预览粘贴内容</button>

              {preview.length > 0 && (
                <div className="import-preview">
                  <div className="import-preview-head">
                    <div><strong>导入预览</strong><span>可导入 {validCount} 个 · 需处理 {preview.length - validCount} 个</span></div>
                    <button className="primary-btn" disabled={!validCount || busy} onClick={confirmImport}>
                      {busy
                        ? (audioProgress ? `生成发音 ${audioProgress.completed}/${audioProgress.total}` : '导入中…')
                        : `确认导入 ${validCount} 个`}
                    </button>
                  </div>
                  {audioProgress && <div className="field-help">正在生成并保存 MP3，请保持页面打开。</div>}
                  <div className="import-table-wrap">
                    <table>
                      <thead><tr><th>行</th><th>英文</th><th>中文</th><th>词性 / 音标</th><th>状态</th></tr></thead>
                      <tbody>
                        {preview.slice(0, 150).map((row, index) => (
                          <tr key={`${row.key}-${index}`} className={row.valid ? '' : 'invalid'}>
                            <td>{row.sourceRow}</td><td>{row.spelling || '—'}</td><td>{row.chinese || '—'}</td>
                            <td>{[row.partOfSpeech, row.phonetic].filter(Boolean).join(' ') || '—'}</td>
                            <td>{row.valid ? '可导入' : row.errors.join('、')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {preview.length > 150 && <div className="field-help">预览只显示前 150 行，确认后会导入全部有效行。</div>}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {tab === 'stats' && (
        <section className="word-admin-section">
          <h3>最近需要关注的错词</h3>
          {!summary?.recentMistakes?.length ? (
            <div className="word-admin-empty">还没有错词记录。</div>
          ) : (
            <div className="mistake-list">
              {summary.recentMistakes.map((item, index) => (
                <div key={`${item.word_id}-${item.answered_at}-${index}`}>
                  <WordSpeaker word={item.word} compact />
                  <p><strong>{item.word.spelling}</strong><span>{item.word.chinese}</span></p>
                  <small>{item.review_date} · {item.mode === 'learn' ? '学习测试' : '复习'}</small>
                  <button
                    className="mini-btn"
                    onClick={async () => {
                      if (!window.confirm(`把“${item.word.spelling}”重新放回学习队列吗？`)) return
                      await resetWordProgress(item.word.id)
                      await refresh(selectedBookId)
                    }}
                  >重新学习</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
