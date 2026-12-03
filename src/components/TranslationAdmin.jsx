import { useEffect, useState } from 'react'
import { getTranslationAdminData, planTranslationWords } from '../store/translations.js'
import TranslationAnswer from './TranslationAnswer.jsx'
import TranslationSyncNotice from './TranslationSyncNotice.jsx'
import './TranslationExercise.css'

export default function TranslationAdmin() {
  const [data, setData] = useState(null), [selected, setSelected] = useState(new Set()), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const load = async () => {
    setBusy(true); setError('')
    try { setData(await getTranslationAdminData()) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  useEffect(() => { let active = true; getTranslationAdminData().then(value => { if (active) setData(value) }).catch(err => { if (active) setError(err.message) }); return () => { active = false } }, [])
  const exportWords = () => {
    const payload = { version: 1, kind: 'translation-uncovered-vocabulary', words: data.unused.map(word => ({ id: word.id, spelling: word.spelling, chinese: word.chinese })), instructions: '生成 type=translation 的句子题。translation.keywords[].words 引用此处 id 和 spelling，词形变化也引用原词 id。语义关键词依序完整覆盖英文。请参考 translation.example.json。' }
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a'); link.href = url; link.download = '尚未加入句子翻译的单词.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const plan = async () => {
    setBusy(true); setError(''); setMessage('')
    try { await planTranslationWords([...selected]); setMessage(`已将 ${selected.size} 个词加入背词规划；今天已练过或需保留当前小组的词安排到明天。`); setSelected(new Set()) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <section className="translation-admin"><h3>句子翻译与词库联动</h3><TranslationSyncNotice /><p>通过“习题管理 → 题库编排”导入翻译 JSON。词形变化请关联原词 id，例如 goes 关联 go；已导入题目（含归档题）会计入覆盖范围。</p><div className="inline-actions"><a href="/exercise-templates/translation.example.json" download>下载翻译 JSON 模板</a><button type="button" className="mini-btn" disabled={busy} onClick={load}>刷新记录</button><button type="button" className="mini-btn" disabled={!data || busy} onClick={exportWords}>一键导出未加入句子翻译的单词（{data?.unused.length ?? '…'}）</button></div>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}{!data && !error && <p>正在读取翻译与单词记录…</p>}
    {data && <><h4>可能不会的词 · {data.missing.length}</h4><p>保留每次未译准确的语义单位关联词，供老师挑选；后续译对不会自动清除。短语内具体哪个词不熟，需结合记录判断。</p><button type="button" className="primary-btn" disabled={busy || !selected.size} onClick={plan}>将所选 {selected.size} 个词加入背词规划</button>{data.missing.map((entry, index) => <article key={entry.id || entry.spelling + index}><strong>{entry.spelling}</strong> · 未译准确 {entry.count} 次{!entry.matches.length && <p>当前词库没有对应单词，请先导入单词，或修正题目中的关联 id。</p>}{entry.matches.map(word => <label key={word.id}><input type="checkbox" checked={selected.has(word.id)} disabled={busy || word.active === false} onChange={() => setSelected(previous => { const next = new Set(previous); if (next.has(word.id)) next.delete(word.id); else next.add(word.id); return next })} />{word.spelling} · {word.chinese}{word.active === false && '（请先启用该词）'}</label>)}</article>)}{!data.missing.length && <p>暂无未译准确的单词记录。</p>}
    <h4>逐句翻译分与作答流水</h4><p>翻译分 = 首次译准确的语义单位所覆盖的英文单词数；每个语义单位整体计分。后续重译不覆盖首答成绩。</p>{data.questions.map(question => {
      const first = data.first.get(question.id), attempts = data.attempts.filter(attempt => attempt.question_id === question.id)
      return <article key={question.id}><strong>{question.stem}</strong><p>首答翻译分：{first ? `${first.wordCount} / ${first.totalWords} 个英文单词` : '未作答'}</p><details><summary>查看全部 {attempts.length} 次翻译</summary>{attempts.map((attempt, index) => <div key={attempt.id}><small>第 {index + 1} 次 · {new Date(attempt.answered_at).toLocaleString('zh-CN')}</small><TranslationAnswer value={attempt.text_answer} /></div>)}</details></article>
    })}</>}
  </section>
}
