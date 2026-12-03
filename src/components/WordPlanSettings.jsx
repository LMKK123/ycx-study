import { useEffect, useState } from 'react'
import { getGrowth } from '../store/growth'
import { saveWordPlanSettings, saveWordStudyMode } from '../store/dailyLearning'
import { DEFAULT_WORD_PLAN_SETTINGS, MAX_WORD_GROUPS, WORD_GROUP_SIZE, normalizeWordPlanSettings, wordPlanTarget } from '../lib/learningPlan'
import { DEFAULT_WORD_STUDY_MODE, normalizeWordStudyMode, getPlanConfig } from '../lib/sketchPlanStrategy'
import WordPlanModeSwitch from './WordPlanModeSwitch'

export default function WordPlanSettings({ onSaved } = {}) {
  const [draft, setDraft] = useState(DEFAULT_WORD_PLAN_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [configured, setConfigured] = useState(false)
  const [ready, setReady] = useState(false)
  const [mode, setMode] = useState(DEFAULT_WORD_STUDY_MODE)
  const [savedMode, setSavedMode] = useState(DEFAULT_WORD_STUDY_MODE)
  const [modeBusy, setModeBusy] = useState(false)
  const [modeError, setModeError] = useState('')
  const [modeMessage, setModeMessage] = useState('')
  const load = async () => {
    setLoading(true); setError(''); setModeError('')
    try {
      const growth = await getGrowth()
      setDraft(normalizeWordPlanSettings(growth.wordPlanSettings))
      setConfigured(!!growth.wordPlanSettings)
      setReady(true)
      const current = normalizeWordStudyMode(growth.wordStudyMode)
      setMode(current); setSavedMode(current)
    } catch (err) { setError(err.message || '设置读取失败，请重试。') }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])
  const save = async event => {
    event.preventDefault()
    setBusy(true); setError(''); setMessage('')
    try {
      setDraft(await saveWordPlanSettings(draft))
      setConfigured(true)
      setMessage('已保存，今天立即生效。已完成的单词和已开始小组的进度会保留，其余名额优先复习，新词补足每日总量。')
      await onSaved?.()
    } catch (err) { setError(err.message || '保存失败，请重试。') }
    finally { setBusy(false) }
  }
  const saveMode = async event => {
    event.preventDefault()
    setModeBusy(true); setModeError(''); setModeMessage('')
    try {
      const saved = await saveWordStudyMode(mode)
      setSavedMode(saved)
      setModeMessage(`背词方案已切换为「${getPlanConfig(saved).label}」，从下一组开始生效。${getPlanConfig(saved).requiresSketch ? '每组答题前先画完本轮缺图的词。' : ''}`)
      await onSaved?.()
    } catch (err) { setModeError(err.message || '保存失败，请重试。') }
    finally { setModeBusy(false) }
  }
  return <>
    <section className="word-admin-section word-plan-settings" aria-label="每日单词量设置">
    <h3>每日单词量</h3>
    <p>每组 {WORD_GROUP_SIZE} 个词，对当前学生的所有单词本生效。两项组数合计为每日总量：优先安排当天到期复习，新词补足差额；复习达到总量时不再安排新词。词库不足时按实际数量学习。</p>
    {loading ? <p role="status">正在读取设置…</p> : <>
      {!configured && !error && <p>当前沿用原计划：复习优先，新词补满 55 个。保存后按以下两项合计设置每日总量。</p>}
      <form onSubmit={save}>
        <div className="word-plan-settings-fields">
          {[["newGroups", '每日新词'], ['reviewGroups', '每日复习']].map(([key, label]) => <label key={key}>
            <span>{label}</span>
            <div><input aria-label={`${label}组数`} type="number" min="0" max={MAX_WORD_GROUPS} step="1" required disabled={busy || !ready} value={draft[key]} onChange={event => { setDraft({ ...draft, [key]: event.target.value }); setMessage('') }} /><span>组 / 天</span></div>
            <small>计入总量 {Number(draft[key]) * WORD_GROUP_SIZE || 0} 个词，实际新词与复习由到期数量决定</small>
          </label>)}
        </div>
        <button className="primary-btn" disabled={busy || !ready}>{busy ? '保存中…' : '保存每日单词量'}</button>
      </form>
    </>}
    <p>每日总量：{wordPlanTarget(draft)} 个词。每项可设置 0–{MAX_WORD_GROUPS} 组，两项合计决定总量。保存后今天立即生效，已完成的单词和已开始小组会保留。</p>
    {error && <div className="word-error" role="alert">{error}<button type="button" disabled={busy || loading} onClick={load}>重新读取</button></div>}
    {message && <p role="status">{message}</p>}
    </section>
    <section className="word-admin-section word-plan-mode" aria-label="背词记忆方案">
    <h3>背词记忆方案</h3>
    <p>按学生独立选择，保存在该学生的学习档案中，不影响每日计划、过关规则和配对游戏。原版模式保持纯文字认读；方案 A / B 会在每组答题前先用画板画完本轮缺图的词（画作只保存在该学生名下），再按“今日第几次遇到这个词”自动切换题型。</p>
    {loading ? <p>正在读取设置…</p> : <form onSubmit={saveMode}>
      <WordPlanModeSwitch value={mode} disabled={modeBusy || !ready} onChange={setMode} />
      <button className="primary-btn" disabled={modeBusy || !ready || mode === savedMode}>{modeBusy ? '保存中…' : '保存背词方案'}</button>
    </form>}
    {modeError && <div className="word-error" role="alert">{modeError}<button type="button" disabled={modeBusy || loading} onClick={load}>重新读取</button></div>}
    {modeMessage && <p role="status">{modeMessage}</p>}
    </section>
  </>
}
