import { buildQuestionOptions, NONE_OF_THE_ABOVE } from '../src/lib/wordQuiz.js'
import { calculateNextInterval, updateWordMemory } from '../src/lib/sspScheduler.js'
import { sessionRetryNeeded } from '../src/lib/wordPractice.js'
import { parsePastedWords, validateWordRows } from '../src/lib/wordImport.js'
import { getStudyDate, toStudyKey } from '../src/utils/date.js'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const pool = [
  ['pretty', '漂亮的', 'adj.'],
  ['safe', '安全的', 'adj.'],
  ['doctor', '医生', 'n.'],
  ['plant', '植物', 'n.'],
  ['money', '钱', 'n.'],
  ['glass', '玻璃杯', 'n.'],
  ['umbrella', '雨伞', 'n.']
].map(([spelling, chinese, partOfSpeech], index) => ({
  id: String(index), spelling, chinese, partOfSpeech
}))

let noneCorrect = 0
for (let i = 0; i < 2000; i++) {
  const question = buildQuestionOptions(pool[0], pool)
  assert(question.options.length === 5, '每题必须恰好有五个选项')
  assert(question.options[4] === NONE_OF_THE_ABOVE, '第五项必须是以上都没有')
  assert(new Set(question.options).size === 5, '题目不能出现重复选项')
  assert(question.correctIndex >= 0 && question.correctIndex <= 4, '正确答案索引越界')
  if (question.correctIndex === 4) noneCorrect += 1
  else assert(question.options[question.correctIndex] === pool[0].chinese, '普通题缺少正确中文')
}
assert(noneCorrect > 220 && noneCorrect < 380, '以上都没有的随机比例明显偏离 15%')

const first = updateWordMemory(
  { learner_id: 'default', word_id: 'pretty', difficulty: 5, review_count: 0, lapse_count: 0 },
  true,
  new Date('2026-08-07T08:00:00+08:00')
)
const second = updateWordMemory(first, true, new Date('2026-08-08T08:00:00+08:00'))
const missed = updateWordMemory(second, false, new Date('2026-08-10T08:00:00+08:00'))
assert(first.next_review_date === '2026-08-08', '新词首次复习应安排在次日')
assert(second.halflife_days > first.halflife_days, '答对后半衰期应增加')
assert(missed.difficulty === second.difficulty + 2, '答错后难度应增加 2')
assert(calculateNextInterval(second.halflife_days) >= 1, '复习间隔不能小于一天')
assert(calculateNextInterval(5000) > 21, '稳定的旧词允许超过三周再复习')
assert(calculateNextInterval(100000) === 999, '复习间隔上限应为 999 天')

// dhp-web-v2：同日重考不走半衰期增长，只安排次日复习。
const sameDayRetry = updateWordMemory(second, true, new Date('2026-08-08T09:00:00+08:00'))
assert(sameDayRetry.halflife_days === second.halflife_days, '同日重考不应增长半衰期')
assert(sameDayRetry.next_review_date === '2026-08-09', '同日重考应安排在次日复习')

const beforeCutoff = new Date(2026, 7, 8, 3, 59, 59)
const atCutoff = new Date(2026, 7, 8, 4, 0, 0)
assert(toStudyKey(beforeCutoff) === '2026-08-07', '凌晨 4 点前应计入前一天')
assert(toStudyKey(atCutoff) === '2026-08-08', '凌晨 4 点起应计入新一天')
assert(getStudyDate(beforeCutoff).getDate() === 7, '学习日日期换算错误')

const beforeCutoffReview = updateWordMemory(
  { learner_id: 'default', word_id: 'safe', difficulty: 5, review_count: 0, lapse_count: 0 },
  true,
  new Date(2026, 7, 8, 3, 0, 0)
)
assert(beforeCutoffReview.next_review_date === '2026-08-08', '凌晨 4 点前学习的次日复习日期错误')

// 错词穿插重考：连续答对两次才算过关。
const attempt = (wordId, isCorrect) => ({ wordId, selectedIndex: 0, isCorrect })
assert(sessionRetryNeeded([attempt('w', true)], 'w') === false, '首次答对不需要重考')
assert(sessionRetryNeeded([attempt('w', false)], 'w') === true, '答错后需要重考')
assert(sessionRetryNeeded([attempt('w', false), attempt('w', true)], 'w') === true, '答错后只连续对一次仍需再考')
assert(sessionRetryNeeded([attempt('w', false), attempt('w', true), attempt('w', true)], 'w') === false, '连续答对两次即过关')
assert(sessionRetryNeeded([attempt('w', false), attempt('w', true), attempt('w', false), attempt('w', true)], 'w') === true, '中途答错应重新计数')

const tab = String.fromCharCode(9)
const newline = String.fromCharCode(10)
const pasted = [
  ['英文', '中文', '词性', '音标'].join(tab),
  ['pretty', '漂亮的', 'adj.', '/ˈprɪti/'].join(tab),
  ['safe', '安全的', 'adj.', '/seɪf/'].join(tab)
].join(newline)
const parsed = validateWordRows(parsePastedWords(pasted))
assert(parsed.length === 2 && parsed.every((row) => row.valid), '表格粘贴解析失败')

console.log(`单词模块测试通过：2000 道随机题，${noneCorrect} 道“以上都没有”，2 行导入数据，凌晨 4 点日期边界正确。`)
