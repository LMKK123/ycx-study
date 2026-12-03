import TranslationAdmin from './TranslationAdmin.jsx'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatStability } from '../lib/wordMemory'
import {
  createWordBook,
  deleteWord,
  deleteWordBook,
  getBookWords,
  getWordAdminSummary,
  getWordBooks,
  getWordMasteryOverview,
  importWords,
  MASTERY_LEVELS,
  resetWordProgress,
  updateWord
} from '../store/words'
import { parsePastedWords, parseWordFile, validateWordRows } from '../lib/wordImport'
import { getStudyDate, toKey } from '../utils/date'
import WordSpeaker from './WordSpeaker'
import WordPlanSettings from './WordPlanSettings'
import WordInsights from './WordInsights'
import { getWordInsights } from '../store/wordInsights'
import { getGrowth } from '../store/growth'
import { saveWordExample } from '../store/twoPassWords'

function WordEditRow({ word, onSaved, onDeleted }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(word)

  const save = async () => {
    if (!draft.spelling.trim() || !draft.chinese.trim()) return
    setBusy(true)
    try {
      await saveWordExample(word.id, draft.example, draft.exampleMeaning, draft.spelling, draft.exampleTranslation || '')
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
          <input className="wide" value={draft.example || ''} aria-label="英文例句" placeholder="英文例句（包含完整单词或短语）" onChange={e => setDraft({ ...draft, example: e.target.value })} />
          <input className="wide" value={draft.exampleTranslation || ''} aria-label="完整中文译文" placeholder="完整中文译文（其中的目标词义将挖空）" onChange={e => setDraft({ ...draft, exampleTranslation: e.target.value })} />
          <input className="wide" value={draft.exampleMeaning || ''} aria-label="例句中目标词的中文意思" placeholder="要挖空的中文词义（须在译文中出现一次）" onChange={e => setDraft({ ...draft, exampleMeaning: e.target.value })} />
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
        <button className="mini-btn" disabled={word.examplesReady === false} title={word.examplesReady === false ? '例句尚未读取，请重试后编辑' : undefined} onClick={() => { setDraft(word); setEditing(true) }}>编辑</button>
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

export default function WordAdmin({ today = getStudyDate(), onChanged }) {
  const [tab, setTab] = useState('books')
  const [insights, setInsights] = useState(null)
  const [insightsLoading, setInsightsLoading] = useState(false)
  const [insightsError, setInsightsError] = useState('')
  const [books, setBooks] = useState([])
  const [selectedBookId, setSelectedBookId] = useState('')
  const [words, setWords] = useState([])
  const [summary, setSummary] = useState(null)
  const [newBookName, setNewBookName] = useState('')
  const [paste, setPaste] = useState('')
  const [preview, setPreview] = useState([])
  const [sourceName, setSourceName] = useState('粘贴导入')
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [summaryError, setSummaryError] = useState('')
  const [mastery, setMastery] = useState(null)
  const [masteryLoading, setMasteryLoading] = useState(false)
  const [masteryError, setMasteryError] = useState('')
  const [masteryLevel, setMasteryLevel] = useState('all')
  const [masteryBook, setMasteryBook] = useState('')
  const [masterySort, setMasterySort] = useState('weak')
  const fileRef = useRef(null)
  const wordsVersion = useRef(0)
  const refreshVersion = useRef(0)
  const summaryVersion = useRef(0)

  const selectedBook = books.find((book) => book.id === selectedBookId)

  const loadWords = useCallback(async (bookId) => {
    const version = ++wordsVersion.current
    setDetailError('')
    if (!bookId) { setWords([]); return [] }
    const raw = await getBookWords(bookId)
    if (version !== wordsVersion.current) return raw
    const list = raw.map(word => ({ ...word, examplesReady: false }))
    setWords(list)
    getGrowth().then(growth => {
      if (version === wordsVersion.current) setWords(raw.map(word => ({ ...word, ...growth.wordExamples?.[word.id], examplesReady: true })))
    }).catch(err => {
      if (version === wordsVersion.current) setDetailError(`词表已加载，例句暂时无法读取：${err?.message || String(err)}`)
    })
    return list
  }, [])

  const refresh = useCallback(async (keepBookId = selectedBookId) => {
    const version = ++refreshVersion.current
    const statsVersion = ++summaryVersion.current
    setLoading(true)
    setError('')
    setSummaryError('')
    setSummary(null)
    getWordAdminSummary(toKey(today)).then(stats => {
      if (statsVersion === summaryVersion.current) setSummary(stats)
    }).catch(err => {
      if (statsVersion === summaryVersion.current) setSummaryError(`统计暂时无法读取：${err?.message || String(err)}`)
    })
    try {
      const bookList = await getWordBooks()
      if (version !== refreshVersion.current) return
      setBooks(bookList)
      setMastery(null)
      setMasteryError('')
      const nextBookId = bookList.some((book) => book.id === keepBookId) ? keepBookId : bookList[0]?.id || ''
      setSelectedBookId(nextBookId)
      await loadWords(nextBookId)
    } catch (err) {
      if (version === refreshVersion.current) setError(err?.message || String(err))
    } finally { if (version === refreshVersion.current) setLoading(false) }
  }, [loadWords, selectedBookId, today])

  useEffect(() => {
    refresh()
    return () => { wordsVersion.current++; refreshVersion.current++; summaryVersion.current++ }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const reloadMastery = useCallback(async () => {
    setMasteryLoading(true)
    try {
      setMastery(await getWordMasteryOverview())
    } catch (err) {
      setMasteryError(err?.message || String(err))
    } finally { setMasteryLoading(false) }
  }, [])

  useEffect(() => {
    if (tab === 'mastery' && !mastery && !masteryLoading && !masteryError) reloadMastery()
  }, [tab, mastery, masteryLoading, masteryError, reloadMastery])

  useEffect(() => {
    if (tab !== 'stats') return
    let active = true
    setInsightsLoading(true)
    getWordInsights().then(data => { if (active) { setInsights(data); setInsightsError('') } })
      .catch(error => { if (active) setInsightsError(error?.message || '读取统计失败') })
      .finally(() => { if (active) setInsightsLoading(false) })
    return () => { active = false }
  }, [tab, summary])

  const chooseBook = async (bookId) => {
    refreshVersion.current++
    setLoading(false)
    setError('')
    setWords([])
    setSelectedBookId(bookId)
    setPreview([])
    try { await loadWords(bookId) } catch (err) { setError(err?.message || String(err)) }
  }

  const addBook = async () => {
    if (!newBookName.trim() || busy) return
    setBusy(true)
    try {
      const created = await createWordBook(newBookName)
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
    try {
      const result = await importWords(selectedBookId, valid, sourceName)
      alert(`导入完成：成功 ${result.imported} 个，跳过 ${result.skipped} 个。`)
      setPreview([])
      setPaste('')
      await refresh(selectedBookId)
      setTab('books')
    } catch (err) { setError(err?.message || String(err)) } finally { setBusy(false) }
  }

  const filteredWords = useMemo(() => {
    const key = filter.trim().toLowerCase()
    if (!key) return words
    return words.filter((word) => [word.spelling, word.chinese, word.tags].some((value) => String(value || '').toLowerCase().includes(key)))
  }, [filter, words])

  const masteryRows = useMemo(() => {
    if (!mastery) return []
    let rows = mastery.entries
    if (masteryBook) rows = rows.filter((entry) => entry.word.bookId === masteryBook)
    if (masteryLevel !== 'all') rows = rows.filter((entry) => entry.level === masteryLevel)
    const levelRank = { weak: 0, learning: 1, consolidating: 2, mastered: 3, untouched: 4 }
    rows = [...rows]
    if (masterySort === 'weak') {
      rows.sort((a, b) => levelRank[a.level] - levelRank[b.level]
        || b.lapseCount - a.lapseCount
        || (a.retention ?? 101) - (b.retention ?? 101))
    } else if (masterySort === 'due') {
      rows.sort((a, b) => (a.nextReviewDate || '9999').localeCompare(b.nextReviewDate || '9999'))
    }
    return rows
  }, [mastery, masteryBook, masteryLevel, masterySort])

  const masteryLabel = (key) => MASTERY_LEVELS.find((level) => level.key === key)

  const validCount = preview.filter((row) => row.valid).length

  if (loading && !books.length && !error) return <div className="word-admin-loading">正在加载单词管理…</div>

  return (
    <div className="word-admin">
      <div className="word-admin-summary">
        <div><strong>{summary?.totalWords ?? '—'}</strong><span>全部单词</span></div>
        <div><strong>{summary?.learnedWords ?? '—'}</strong><span>已经学习</span></div>
        <div><strong>{summary?.dueToday ?? '—'}</strong><span>今日到期</span></div>
        <div><strong>{summary?.accuracyToday == null ? '—' : `${summary.accuracyToday}%`}</strong><span>今日正确</span></div>
      </div>

      {(error || detailError || summaryError || masteryError) && <div className="word-error" role="alert">{[error, detailError, summaryError, masteryError].filter(Boolean).join('；')}<button disabled={loading} onClick={() => refresh()}>重新加载</button></div>}

      <WordPlanSettings onSaved={onChanged} />

      <div className="word-admin-tabs">
        <button className={tab === 'books' ? 'active' : ''} onClick={() => setTab('books')}>单词本</button>
        <button className={tab === 'import' ? 'active' : ''} onClick={() => setTab('import')}>批量导入</button>
        <button className={tab === 'mastery' ? 'active' : ''} onClick={() => setTab('mastery')}>掌握情况</button>
        <button className={tab === 'translation' ? 'active' : ''} onClick={() => setTab('translation')}>句子翻译</button>
        <button className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>学习情况</button>
      </div>

      {tab === 'translation' && <TranslationAdmin />}
      {tab === 'books' && (
        <>
          <section className="word-admin-section">
            <h3>新建单词本</h3>
            <div className="word-book-create">
              <input value={newBookName} placeholder="例如：暑假 Day 04" onChange={(e) => setNewBookName(e.target.value)} />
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
                    <span>每日学习量使用上方的统一组数设置</span>
                  </div>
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
                placeholder={'英文\t中文\t词性\t音标\t英文例句\t中文译文\t例句词义\npretty\t漂亮的\tadj.\t/ˈprɪti/\tThis is a pretty flower.\t这是一朵漂亮的花。\t漂亮的'}
              />
              <button className="mini-btn" disabled={!paste.trim()} onClick={() => makePreview(parsePastedWords(paste))}>预览粘贴内容</button>

              {preview.length > 0 && (
                <div className="import-preview">
                  <div className="import-preview-head">
                    <div><strong>导入预览</strong><span>可导入 {validCount} 个 · 需处理 {preview.length - validCount} 个</span></div>
                    <button className="primary-btn" disabled={!validCount || busy} onClick={confirmImport}>
                      {busy ? '导入中…' : `确认导入 ${validCount} 个`}
                    </button>
                  </div>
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

      {tab === 'mastery' && (
        masteryLoading && !mastery ? (
          <div className="word-admin-loading">正在统计掌握情况…</div>
        ) : !mastery ? null : (
          <>
            <section className="word-admin-section">
              <h3>先回忆等待时间</h3>
              <p>全部记录平均：{mastery.recalls?.count ? `${mastery.recalls.average.toFixed(1)} 秒（${mastery.recalls.count} 次）` : '暂无记录'}</p>
              {mastery.recalls?.words.map(row => <p key={row.wordId}><strong>{row.spelling}</strong> · 平均 {row.average.toFixed(1)} 秒 · {row.count} 次</p>)}
            </section>
            <section className="word-admin-section">
              <h3>近 7 天学习趋势</h3>
              <div className="mastery-trend">
                {mastery.trend.map((day) => {
                  const max = Math.max(1, ...mastery.trend.map((item) => item.learned + item.reviewed))
                  return (
                    <div className="trend-col" key={day.date}>
                      <span className="trend-acc">{day.accuracy == null ? '—' : `${day.accuracy}%`}</span>
                      <div className="trend-bars">
                        <i className="learn" style={{ height: `${day.learned / max * 100}%` }} title={`新学 ${day.learned} 个`} />
                        <i className="review" style={{ height: `${day.reviewed / max * 100}%` }} title={`复习 ${day.reviewed} 个`} />
                      </div>
                      <span className="trend-date">{day.date.slice(5)}</span>
                    </div>
                  )
                })}
              </div>
              <div className="trend-legend"><i className="learn" />新学<i className="review" />复习 · 顶部为当日正确率</div>
            </section>

            <section className="word-admin-section">
              <h3>单词本进度</h3>
              {mastery.books.length === 0 ? (
                <div className="word-admin-empty">还没有启用中的单词。</div>
              ) : mastery.books.map((book) => (
                <div className="book-progress" key={book.id}>
                  <div className="book-progress-head">
                    <strong>{book.name}{book.active ? '' : '（已停用）'}</strong>
                    <span>已掌握 {book.counts.mastered} / {book.total}</span>
                  </div>
                  <div className="book-progress-bar">
                    {MASTERY_LEVELS.map((level) => book.counts[level.key] > 0 && (
                      <i
                        key={level.key}
                        className={`seg-${level.key}`}
                        style={{ width: `${book.counts[level.key] / book.total * 100}%` }}
                        title={`${level.label} ${book.counts[level.key]} 个`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </section>

            <section className="word-admin-section">
              <h3>单词掌握档案</h3>
              <div className="mastery-chips">
                <button className={masteryLevel === 'all' ? 'active' : ''} onClick={() => setMasteryLevel('all')}>
                  全部 <b>{mastery.entries.length}</b>
                </button>
                {MASTERY_LEVELS.map((level) => (
                  <button
                    key={level.key}
                    className={`${masteryLevel === level.key ? 'active ' : ''}chip-${level.key}`}
                    onClick={() => setMasteryLevel(masteryLevel === level.key ? 'all' : level.key)}
                  >
                    {level.emoji} {level.label} <b>{mastery.levelCounts[level.key]}</b>
                  </button>
                ))}
              </div>
              <div className="mastery-tools">
                <select value={masteryBook} onChange={(e) => setMasteryBook(e.target.value)}>
                  <option value="">全部单词本</option>
                  {mastery.books.map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
                </select>
                <select value={masterySort} onChange={(e) => setMasterySort(e.target.value)}>
                  <option value="weak">薄弱优先</option>
                  <option value="due">按下次复习</option>
                  <option value="order">按单词本顺序</option>
                </select>
                <button className="mini-btn" disabled={masteryLoading} onClick={reloadMastery}>{masteryLoading ? '刷新中…' : '刷新'}</button>
              </div>
              {masteryRows.length === 0 ? (
                <div className="word-admin-empty">没有符合条件的单词。</div>
              ) : (
                <div className="mastery-table-wrap">
                  <table className="mastery-table">
                    <thead>
                      <tr><th>单词</th><th>记忆阶段</th><th>复习/错误</th><th>稳定性</th><th>预计回忆</th><th>下次复习</th><th></th></tr>
                    </thead>
                    <tbody>
                      {masteryRows.slice(0, 200).map((entry) => (
                        <tr key={entry.word.id} className={`row-${entry.level}`}>
                          <td><strong>{entry.word.spelling}</strong><span>{entry.word.chinese}</span></td>
                          <td><i className={`level-tag tag-${entry.level}`}>{entry.memory?.label || masteryLabel(entry.level)?.label}</i></td>
                          <td>{entry.reviewCount} / <b className={entry.lapseCount ? 'has-lapse' : ''}>{entry.lapseCount}</b></td>
                          <td>{formatStability(entry.memory?.stabilityDays)}</td>
                          <td>{entry.retention == null ? '—' : `${entry.retention}%`}</td>
                          <td>{entry.nextReviewDate ? entry.nextReviewDate.slice(5) : '—'}</td>
                          <td>
                            {entry.reviewCount > 0 && (
                              <button
                                className="mini-btn"
                                onClick={async () => {
                                  if (!window.confirm(`把“${entry.word.spelling}”重新放回学习队列吗？`)) return
                                  await resetWordProgress(entry.word.id)
                                  await reloadMastery()
                                }}
                              >重学</button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {masteryRows.length > 200 && <div className="field-help">只显示前 200 个，可用筛选缩小范围。</div>}
                </div>
              )}
            </section>
          </>
        )
      )}

      {tab === 'stats' && (
        <>
        <WordInsights data={insights} loading={insightsLoading || (!insights && !insightsError)} error={insightsError} />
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
        </>
      )}
    </div>
  )
}
