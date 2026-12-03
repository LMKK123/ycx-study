import { useMemo, useState } from 'react'
import { parseDailyExercisePackage } from '../lib/exerciseImport'
import { EXERCISE_TYPES, exerciseCorrectText } from '../lib/exerciseTypes'
import { importDailyExercisePackage } from '../store/exercises'

export default function DailyExercisePackageImport({ enabled = true, onImported, scope = 'daily' }) {
  const classroom = scope === 'classroom'
  const [packageData, setPackageData] = useState(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const typeSummary = useMemo(() => {
    const counts = new Map()
    for (const question of packageData?.questions || []) {
      counts.set(question.questionType, (counts.get(question.questionType) || 0) + 1)
    }
    return [...counts].map(([type, count]) => `${EXERCISE_TYPES[type]?.label || type} ${count} 题`).join(' · ')
  }, [packageData])

  const readFile = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    setFileName(file.name)
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('练习包请控制在 2 MB 以内。')
      setPackageData(parseDailyExercisePackage(await file.text()))
    } catch (err) {
      setPackageData(null)
      setError(err?.message || String(err))
    } finally {
      event.target.value = ''
    }
  }

  const doImport = async () => {
    if (!enabled || busy || !packageData?.valid) return
    setBusy(true)
    setError('')
    let saved = false
    try {
      const result = await importDailyExercisePackage(packageData, scope)
      saved = true
      setPackageData(null)
      setFileName('')
      await onImported?.(result)
    } catch (err) {
      setError(saved ? `练习包已保存，但刷新${classroom ? '课堂题库' : '今日安排'}失败：${err?.message || err}。${classroom ? '请重新打开课堂管理' : '请点击“刷新列表”'}，无需重复导入。` : err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }

  return <details className="today-ai-import" open>
    <summary><span>✨</span><div><strong>{classroom ? '导入 AI 课堂练习包' : '导入 AI 今日练习包'}</strong><small>一个 JSON 文件，同时加入预学卡、题型和题目</small></div></summary>
    <div className="today-ai-import-body">
      <p>{classroom ? '使用与每日练习相同的 JSON 练习包。检查内容后，导入为独立课堂模块，学生可在上课练习中选择题集开始作答。' : '把提示词交给网页模型生成 JSON 文件，再在这里选择文件。检查内容后，点击导入即可加入今天的安排。'}</p>
      <div className="today-ai-import-links">
        <a href="/exercise-templates/ai-daily-exercise-prompt.txt" download>下载网页模型提示词</a>
        <a href="/exercise-templates/daily-exercise-package.example.json" download>下载可导入示例</a>
        <label>选择 JSON 文件<input aria-label={classroom ? '选择 AI 课堂练习包' : '选择 AI 今日练习包'} type="file" accept=".json,application/json" disabled={busy || !enabled} onChange={readFile} /></label>
      </div>
      {!enabled && <p className="today-ai-import-warning">只能给今天导入新练习；历史日期仅供查看。</p>}
      {error && <p className="today-ai-import-warning" role="alert">{error}</p>}
      {packageData && <div className={`today-ai-import-preview${packageData.valid ? '' : ' invalid'}`}>
        <div><strong>{packageData.title || fileName || '未识别到模块标题'}</strong><span>{packageData.questions.length} 道题 · {packageData.studyCards.length} 张预学卡</span></div>
        {typeSummary && <p>{typeSummary}</p>}
        {packageData.description && <p>{packageData.description}</p>}
        <p>{classroom ? '导入时会新建课堂模块；如有重名会自动编号，原有课堂题目和作答记录会保留。' : '导入时会新建模块；如有重名会自动编号。原有今日安排会保留。'}</p>
        {!!packageData.errors.length && <ul>{packageData.errors.map((message, index) => <li key={index}>{message}</li>)}</ul>}
        {!!packageData.items.length && <details className="today-ai-content-preview"><summary>检查预学卡、题目与答案</summary><ol>{packageData.items.map((item, index) => <li key={index}>
          {item.itemType === 'study_card' ? <><strong>预学卡 · {item.caption || '单词变化'}</strong><p>{item.wordPairs.map(pair => `${pair.left} → ${pair.right}（${pair.chinese}）`).join('；')}</p></> : <><strong>{EXERCISE_TYPES[item.questionType]?.label || '未知题型'} · {item.stem}</strong>{item.context && <p>{item.context}</p>}{!!item.options.length && <p>{item.options.map((text, i) => `${String.fromCharCode(65 + i)}. ${text}`).join(' / ')}</p>}<p>答案：{exerciseCorrectText(item)}</p>{item.explanation && <p>解析：{item.explanation}</p>}</>}
        </li>)}</ol></details>}
        <button className="primary-btn" disabled={!enabled || busy || !packageData.valid} onClick={doImport}>{busy ? '正在导入…' : `导入到${classroom ? '课堂' : '今日'}练习（${packageData.questions.length} 题）`}</button>
      </div>}
    </div>
  </details>
}
