// 手绘背单词策略引擎：按学生配置在 BKT / FSRS 流水线之前决定“这一题出什么题型”。
// 只读取 BKT 的 reviewDay / attempts，不参与任何过关或记忆计算。
export const WORD_STUDY_MODES = {
  LEGACY: 'LEGACY',
  PLAN_A: 'PLAN_A',
  PLAN_B: 'PLAN_B'
}

export const QUESTION_TYPES = {
  EN_IMG_TO_CN: 'EN_IMG_TO_CN', // 看 英文 + 自己的画 -> 选中文
  IMG_TO_EN: 'IMG_TO_EN',       // 看 自己的画 -> 选英文
  EN_TO_CN: 'EN_TO_CN',         // 看 纯英文 -> 选中文（兼容 15% 没有正确答案）
  CN_TO_IMG: 'CN_TO_IMG',       // 看 中文 -> 选自己的画（2x2）
  CN_TO_EN: 'CN_TO_EN'          // 看 纯中文 -> 选英文
}

export const DEFAULT_WORD_STUDY_MODE = WORD_STUDY_MODES.LEGACY

export const PLAN_CONFIGS = {
  [WORD_STUDY_MODES.LEGACY]: {
    id: WORD_STUDY_MODES.LEGACY,
    label: '原版模式 · 纯文字认读',
    shortLabel: '原版',
    description: '不启用手绘板，保持原有“看英文选中文”单一路径',
    requiresSketch: false,
    revealSketchOnError: false,
    firstDayPipeline: [QUESTION_TYPES.EN_TO_CN],
    reviewDayPipeline: [QUESTION_TYPES.EN_TO_CN]
  },
  [WORD_STUDY_MODES.PLAN_A]: {
    id: WORD_STUDY_MODES.PLAN_A,
    label: '方案 A · 渐进扶梯型（手绘）',
    shortLabel: '方案 A',
    description: '高安全感：先图文同框，再看图选英，逐步过渡到纯英选中，适合低龄或易畏难学生',
    requiresSketch: true,
    revealSketchOnError: false,
    // 对齐 BKT 新词首日约 4 次过关：第1次图文 → 第2次图选英 → 第3、4次纯英选中
    firstDayPipeline: [QUESTION_TYPES.EN_IMG_TO_CN, QUESTION_TYPES.IMG_TO_EN, QUESTION_TYPES.EN_TO_CN, QUESTION_TYPES.EN_TO_CN],
    // 隔日复习：首答看图选英（首答错进入重练后：看中选图 → 纯英选中）
    reviewDayPipeline: [QUESTION_TYPES.IMG_TO_EN, QUESTION_TYPES.CN_TO_IMG, QUESTION_TYPES.EN_TO_CN]
  },
  [WORD_STUDY_MODES.PLAN_B]: {
    id: WORD_STUDY_MODES.PLAN_B,
    label: '方案 B · 快速脱图直连型（手绘）',
    shortLabel: '方案 B',
    description: '画完即拆辅助轮：强化英中直连速度，答错时闪现手绘图作为急救锚点，适合提速与备考',
    requiresSketch: true,
    revealSketchOnError: true,
    // 对齐 BKT 新词首日约 4 次过关：纯英选中 → 看图选英 → 纯中选英 → 纯英选中收口
    firstDayPipeline: [QUESTION_TYPES.EN_TO_CN, QUESTION_TYPES.IMG_TO_EN, QUESTION_TYPES.CN_TO_EN, QUESTION_TYPES.EN_TO_CN],
    // 隔日复习：首答无图盲测（答对立刻触发隔日首答过关）；答错重练走双向文字
    reviewDayPipeline: [QUESTION_TYPES.EN_TO_CN, QUESTION_TYPES.CN_TO_EN, QUESTION_TYPES.EN_TO_CN]
  }
}

export function getPlanConfig(mode) {
  return PLAN_CONFIGS[mode] || PLAN_CONFIGS[DEFAULT_WORD_STUDY_MODE]
}

export function normalizeWordStudyMode(mode) {
  return Object.values(WORD_STUDY_MODES).includes(mode) ? mode : DEFAULT_WORD_STUDY_MODE
}

/**
 * 计算某个词在当前这一题应该出什么题型
 * @param {object} params
 * @param {string} params.mode 学生配置的模式
 * @param {boolean} params.isReviewDay 是否为隔日复习词（BKT 的 reviewDay）
 * @param {number} params.attemptIndex 该词今天已经作答过的次数（0 表示今天第 1 次遇到）
 * @param {boolean} params.hasSelfSketch 该词是否已有手绘图
 * @param {number} params.availableSketchCount 可用于 CN_TO_IMG 选项的画作总数（含当前词）
 * @returns {string} QUESTION_TYPES 之一
 */
export function getNextQuestionType({ mode, isReviewDay = false, attemptIndex = 0, hasSelfSketch = false, availableSketchCount = 0 }) {
  const config = getPlanConfig(mode)
  if (!config.requiresSketch || !hasSelfSketch) return QUESTION_TYPES.EN_TO_CN

  const pipeline = isReviewDay ? config.reviewDayPipeline : config.firstDayPipeline
  const safeIndex = Math.min(Math.max(0, attemptIndex), pipeline.length - 1)
  let nextType = pipeline[safeIndex]

  // 轮到 CN_TO_IMG（2x2 选图）但可用画作不足 4 张时，降级为看图选英
  if (nextType === QUESTION_TYPES.CN_TO_IMG && availableSketchCount < 4) nextType = QUESTION_TYPES.IMG_TO_EN
  return nextType
}

/**
 * 当前轮（5 词或 6 词）中还没有画作的词。
 * 每轮开始前集中画完，既制造自然提取间隔，也保证 CN_TO_IMG 有足够干扰图。
 */
export function getWordsNeedingSketch(roundWords, sketchMap, mode) {
  const config = getPlanConfig(mode)
  if (!config.requiresSketch) return []
  return roundWords.filter(word => !sketchMap?.[word.id])
}
