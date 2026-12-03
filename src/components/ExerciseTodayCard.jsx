export default function ExerciseTodayCard({ stats, loading, onStart }) {
  const remaining = stats?.remainingCount || 0
  const mistakes = stats?.mistakeCount || 0
  const scheduledMistakes = stats?.scheduledMistakeCount || 0

  return (
    <section className="exercise-today-card">
      <div className="exercise-card-decoration" aria-hidden="true">✦</div>
      <div className="exercise-today-head">
        <div>
          <span className="exercise-today-kicker">QUIZ ARENA</span>
          <h2>🧩 习题闯关</h2>
        </div>
        {stats?.available && stats?.hasQuestions && (
          <span className="exercise-set-count">{stats.setCount} 个习题集</span>
        )}
      </div>

      {loading ? (
        <div className="exercise-card-loading">正在清点今天的习题…</div>
      ) : !stats?.available ? (
        <div className="exercise-card-empty">
          <strong>习题模块准备就绪</strong>
          <span>运行数据库脚本后，就能从后台批量导入题目</span>
        </div>
      ) : !stats?.hasQuestions ? (
        <div className="exercise-card-empty">
          <strong>还没有习题</strong>
          <span>请从家长后台新建习题集并粘贴导入</span>
        </div>
      ) : (
        <>
          <div className="exercise-today-progress">
            <div>
              <strong>{remaining ? `${remaining} 道待完成` : '全部通关啦！'}</strong>
              <span>共 {stats.totalCount} 道题</span>
            </div>
            <div className="exercise-today-metrics">
              <span><b>{stats.completedToday}</b><small>今日完成</small></span>
              <span><b>{stats.accuracy == null ? '—' : `${stats.accuracy}%`}</b><small>今日正确率</small></span>
            </div>
          </div>
          <div className="exercise-today-actions">
            <button className="exercise-action practice" onClick={() => onStart('practice')}>
              <span className="exercise-action-icon">🚀</span>
              <span><strong>进入练习</strong><small>{remaining ? `${remaining} 道等你挑战` : '看看通关记录'}</small></span>
              <i>›</i>
            </button>
            <button className="exercise-action mistakes" onClick={() => onStart('mistakes')}>
              <span className="exercise-action-icon">📒</span>
              <span><strong>错题集</strong><small>{mistakes ? `${mistakes} 道今日到期` : scheduledMistakes ? `今日已完成 · ${scheduledMistakes} 道按曲线安排中` : '目前没有错题'}</small></span>
              <i>›</i>
            </button>
          </div>
        </>
      )}
    </section>
  )
}
