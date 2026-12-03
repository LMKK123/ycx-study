import { WORD_STUDY_MODES, PLAN_CONFIGS, normalizeWordStudyMode } from '../lib/sketchPlanStrategy'

const ORDER = [WORD_STUDY_MODES.PLAN_B, WORD_STUDY_MODES.PLAN_A, WORD_STUDY_MODES.LEGACY]

// 背词记忆方案切换：每个学生独立选择，LEGACY 保持原版纯文字认读。
export default function WordPlanModeSwitch({ value, onChange, disabled = false }) {
  const current = normalizeWordStudyMode(value)
  return <div className="word-plan-mode-options" role="radiogroup" aria-label="背词记忆方案">
    {ORDER.map(id => {
      const config = PLAN_CONFIGS[id]
      const active = current === id
      return <button key={id} type="button" role="radio" aria-checked={active} className={`word-plan-mode-card${active ? ' active' : ''}`} disabled={disabled}
        onClick={() => { if (!active) onChange?.(id) }}>
        <strong>{config.label}</strong>
        <span>{config.description}</span>
      </button>
    })}
  </div>
}
