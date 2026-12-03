import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { orderedWordLogs, replayWordMemory, scheduleWordMemory, continueWordMemory, wordScheduler, formatStability } from '../src/lib/wordMemory.js'
import { scheduleWordObservation } from '../src/lib/twoPassWords.js'
import { calculateRecallProbability } from '../src/lib/sspScheduler.js'
import { toStudyKey } from '../src/utils/date.js'

const input = process.argv[2] || '.tmp/memory-validation/history-all.json'
const raw = await readFile(input, 'utf8'), records = JSON.parse(raw)
const split = '2026-10-01', groups = new Map(), predictions = [], failureCases = [], stress = []
for (const log of records) {
  const key = `${log.learner_id}:${log.word_id}`
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key).push(log)
}
let practices = 0, scheduled = 0, aggregateRows = 0
for (const history of groups.values()) {
  const logs = orderedWordLogs(history)
  const spelling = logs[0].spelling, special = ['ocean', 'example'].includes(spelling.toLowerCase())
  let previous = logs[0].state_before || {}, card = continueWordMemory(previous.fsrs, previous, logs[0].answered_at)
  let everyCard = previous.fsrs || null, everyPrevious = previous, day, errors = 0, firstAnswers = [], previousFailure = false
  for (const log of logs) {
    const now = new Date(log.answered_at), date = toStudyKey(now), first = date !== day
    if (first) { day = date; errors = 0 }
    const aggregate = /two-pass|daily-pass/.test(log.algorithm_version || '')
    if (aggregate) aggregateRows++
    // Evaluate before observing this answer. No aggregate two-probe label or
    // immediate same-day practice enters the prediction benchmark.
    if (first && date >= split && !aggregate && card.last_review && firstAnswers.length >= 3) {
      const old = log.state_before
      if (old?.last_review_at && Number(old.halflife_days) > 0) predictions.push({
        spelling, special, date, correct: log.is_correct, afterFailure: previousFailure,
        old: calculateRecallProbability((now - new Date(old.last_review_at)) / 86400000, Number(old.halflife_days)),
        everyAnswer: everyCard?.last_review ? wordScheduler.get_retrievability(everyCard, now, false) : null,
        revised: wordScheduler.get_retrievability(card, now, false)
      })
    }
    const isolatedMiss = first && !log.is_correct && firstAnswers.length >= 3 && firstAnswers.slice(-3).every(Boolean)
    if (!log.is_correct) errors++
    const result = scheduleWordMemory(card, { ...previous, learner_id: log.learner_id, word_id: log.word_id }, log.is_correct, errors, now)
    const every = scheduleWordObservation(everyCard, { ...everyPrevious, learner_id: log.learner_id, word_id: log.word_id }, log.is_correct, errors, now)
    if (isolatedMiss) failureCases.push({ word: spelling, date, previousCorrectDays: 3,
      beforePhase: result.observation.phase_before, afterPhase: result.observation.phase_after,
      beforeStability: card.stability, afterStability: result.card.stability,
      nextStepMinutes: (+new Date(result.card.due) - now) / 60000,
      dailyReviewDate: result.state.next_review_date })
    if (first) { firstAnswers.push(log.is_correct); previousFailure = !log.is_correct }
    if (result.observation.kind === 'practice') practices++; else scheduled++
    card = result.card; previous = result.state; everyCard = every.card; everyPrevious = every.state
  }
  if (special) {
    const old = logs.at(-1).state_after
    const replay = replayWordMemory(logs)
    stress.push({ word: spelling, answers: logs.length, oldStability: old.fsrs?.stability,
      newStability: card.stability, phase: replay.timeline.at(-1).observation.phase_after,
      due: card.due, dailyReviewDate: previous.next_review_date,
      practiceAnswers: replay.timeline.filter(item => item.observation.kind === 'practice').length })
  }
}
function metrics(rows, key) {
  const valid = rows.filter(row => Number.isFinite(row[key]))
  if (!valid.length) return { n: 0, brier: null, logLoss: null }
  const loss = row => { const p = Math.max(1e-6, Math.min(1 - 1e-6, row[key])); return -(row.correct ? Math.log(p) : Math.log(1 - p)) }
  return { n: valid.length, accuracy: valid.filter(r => r.correct).length / valid.length,
    meanPrediction: valid.reduce((sum, r) => sum + r[key], 0) / valid.length,
    brier: valid.reduce((sum,r) => sum + (r[key] - Number(r.correct)) ** 2, 0) / valid.length,
    logLoss: valid.reduce((sum,r) => sum + loss(r), 0) / valid.length }
}
const cohort = predictions.filter(p => !p.special)
const report = { split, sourceSHA256: createHash('sha256').update(raw).digest('hex'),
  sourceRecords: records.length, learnerWords: groups.size,
  learners: new Set(records.map(r => r.learner_id)).size, scheduled, practices, aggregateRows,
  benchmark: Object.fromEntries(['old','everyAnswer','revised'].map(key => [key, metrics(cohort,key)])),
  afterFailure: Object.fromEntries(['old','everyAnswer','revised'].map(key => [key, metrics(cohort.filter(p => p.afterFailure),key)])),
  failureCases, stress }
await mkdir('docs/validation', { recursive: true })
await writeFile('docs/validation/word-memory-validation.json', JSON.stringify(report,null,2))
const labels = { old: '原界面回忆公式（历史真实状态）', everyAnswer: '原逐答 FSRS（同源历史重放）', revised: '完整 FSRS＋到期学习步骤' }
const table = values => Object.entries(values).map(([key,m]) => `| ${labels[key]} | ${m.n} | ${m.brier?.toFixed(4) ?? '—'} | ${m.logLoss?.toFixed(4) ?? '—'} |`).join('\n')
const md = `# 单词长期记忆历史验证\n\n验证数据读取于 2026-10-17，源文件 SHA-256：\`${report.sourceSHA256}\`。只读导出 ${records.length} 条记录，涉及 ${groups.size} 个学生-单词组合、${report.learners} 位学生。原始记录保存在受 Git 忽略保护的本地目录，本文只包含汇总和单词案例。\n\n## 口径\n\n在 ${split} 前有至少三个学习日记录的词中，纳入全部符合条件的组合，另加 ocean、example 两个压力案例。后两个案例不计入总体预测分数。按真实时间依次重放，每次先预测再读本次答案，不用未来结果调整参数。仅在 ${split} 起、已有至少三个学习日历史的每日首次作答上评分；当日重练及旧版合并两遍的记录不作评测标签。旧版合并记录仍作为历史观测重放，无法从合并日志还原完整提示条件，是数据限制。\n\n每日过关算法保持原样。本次比较的是下一次独立作答的预测，而不是当天完成百分比。选择题可能猜对，且新旧规则下提示方式不同；以下是回放表现，不能等同真实记忆率或新调度上线后的因果效果。\n\n## 时间外预测\n\nBrier 分数与对数损失越低越好。旧熟悉度百分比没有概率含义，不把它当作预测概率。原回忆公式使用每条日志记录的真实旧状态；逐答 FSRS 与新接入使用同一段历史及相同初始记录。\n\n| 模型 | 样本 | Brier | 对数损失 |\n|---|---:|---:|---:|\n${table(report.benchmark)}\n\n## 上次首答错误后的下一学习日\n\n| 模型 | 样本 | Brier | 对数损失 |\n|---|---:|---:|---:|\n${table(report.afterFailure)}\n\n## 连续三个学习日首答正确后的一次首答错误\n\n发现 ${failureCases.length} 个案例。不能仅凭日志确定是否“偶然失误”；这里检验的是它们能否进入重新学习并保留已有记忆参数。\n\n| 单词 | 日期 | 状态变化 | 稳定性变化 | 下一步骤 | 每日计划复习日 |\n|---|---|---|---|---|---|\n${failureCases.map(c=>`| ${c.word} | ${c.date} | ${c.beforePhase} → ${c.afterPhase} | ${formatStability(c.beforeStability)} → ${formatStability(c.afterStability)} | ${c.nextStepMinutes} 分钟 | ${c.dailyReviewDate} |`).join('\n')}\n\n## 截图压力案例\n\n| 单词 | 原稳定性 | 历史重放稳定性 | 阶段 | 提前巩固记录数 |\n|---|---|---|---|---:|\n${stress.map(c=>`| ${c.word} | ${formatStability(c.oldStability)} | ${formatStability(c.newStability)} | ${c.phase} | ${c.practiceAnswers} |`).join('\n')}\n\n共记录 ${scheduled} 次有效调度观测与 ${practices} 次尚未到期的练习。全部作答仍保留。新接入使用 ts-fsrs 5.4.2 的完整卡片、状态机及原生日志，目标保持率 90%、最长间隔 21 天、学习步骤 1/10 分钟、重新学习步骤 10 分钟。提前的同日练习不重复更新卡片；新学习日首答仍作为独立观测。每日计划延续原规则：首次学习或当天出错次日复习，已过关词不在当日重新入队；分钟级 due 单独保留，未完成的学习步骤随下一次每日复习继续。\n\n参数没有针对本批记录拟合，样本小且来自少数学生，不能宣称新模型已经全面更准。应同时查看总体和错后分组结果；后续用上线后的独立首次作答继续检验。\n\n复现：\`node scripts/validate-word-memory.mjs <只读导出的历史 JSON>\`。实现依据：[ts-fsrs 官方文档](https://open-spaced-repetition.github.io/ts-fsrs/)。\n`
const assessment = `本组 ${report.benchmark.revised.n} 次预测中，新方案的 Brier 为 ${report.benchmark.revised.brier.toFixed(4)}，低于旧界面所用的半衰期回忆公式（${report.benchmark.old.brier.toFixed(4)}），但高于原逐答 FSRS（${report.benchmark.everyAnswer.brier.toFixed(4)}）。因此不能说新方案的预测比原逐答 FSRS 更准确；它解决的是同一天提前重练反复压低长期记忆状态的问题，预测表现还需继续用新数据验证。`
await writeFile('docs/validation/单词长期记忆验证.md', md.replace('## 上次首答错误后的下一学习日', `${assessment}\n\n## 上次首答错误后的下一学习日`))
console.log(JSON.stringify(report,null,2))
