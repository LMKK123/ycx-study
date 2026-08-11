export default function WordTodayCard({ stats, loading, onStart, onOpen }) {
  const newCount = stats?.newCount || 0
  const reviewCount = stats?.reviewCount || 0
  const done = (stats?.learnedToday || 0) + (stats?.reviewedToday || 0)
  const remaining = newCount + reviewCount

  return (
    <section className="word-today-card">
      <div className="word-today-head">
        <div>
          <span className="word-today-kicker">WORD GARDEN</span>
          <h2>🌱 今日单词</h2>
        </div>
        <button className="word-today-open" onClick={onOpen}>学习记录 ›</button>
      </div>

      {loading ? (
        <div className="word-today-loading">正在整理今天的单词…</div>
      ) : !stats?.hasWords ? (
        <div className="word-today-empty">
          <strong>还没有单词</strong>
          <span>请家长从后台导入单词表</span>
        </div>
      ) : (
        <>
          <div className="word-today-progress">
            <strong>{remaining ? `${remaining} 个待完成` : '今天完成啦！'}</strong>
            <span>今日已完成 {done} 个{stats?.accuracy != null ? ` · 正确率 ${stats.accuracy}%` : ''}</span>
          </div>
          <div className="word-today-actions">
            <button
              className="word-action learn"
              onClick={() => onStart('learn')}
              disabled={newCount === 0}
            >
              <span className="word-action-icon">📖</span>
              <span><strong>开始学习</strong><small>{newCount} 个新词</small></span>
            </button>
            <button
              className="word-action review"
              onClick={() => onStart('review')}
              disabled={reviewCount === 0}
            >
              <span className="word-action-icon">🔁</span>
              <span><strong>开始复习</strong><small>{reviewCount} 个到期</small></span>
            </button>
          </div>
        </>
      )}
    </section>
  )
}

