import { useEffect, useMemo, useState } from 'react'
import { getMemoryOverview, MEMORY_DAYS } from '../store/tasks'
import KnowledgePoints from './KnowledgePoints'

// Number of most-recent finished tasks kept visible before collapsing.
const RECENT_VISIBLE = 3

// Memory center: two tabs sharing the 🧠 entry.
// "kp" tracks weak knowledge points manually; "tasks" is the memory-curve overview.
export default function MemoryOverview({ onClose }) {
  const [tab, setTab] = useState('kp')
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let alive = true
    getMemoryOverview()
      .then((g) => { if (alive) setGroups(g) })
      .catch((e) => alert('读取失败：' + (e?.message || e)))
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const isFullyDone = (g) => MEMORY_DAYS.every((d) => g.days[d] && g.days[d].completed)

  const { active, recentDone, restDone } = useMemo(() => {
    const active = groups.filter((g) => !isFullyDone(g))
    const done = groups
      .filter(isFullyDone)
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''))
    return {
      active,
      recentDone: done.slice(0, RECENT_VISIBLE),
      restDone: done.slice(RECENT_VISIBLE)
    }
  }, [groups])

  const renderRow = (g, gray) => (
    <tr key={g.groupId} className={gray ? 'mem-row-done' : ''}>
      <td className="mem-name-col">{g.title}</td>
      {MEMORY_DAYS.map((d) => (
        <td key={d}>
          {g.days[d]
            ? (g.days[d].completed
              ? <span className="mem-ok">✓</span>
              : <span className="mem-no">○</span>)
            : <span className="mem-na">-</span>}
        </td>
      ))}
    </tr>
  )

  const Table = ({ rows }) => (
    <div className="mem-table-wrap">
      <table className="mem-table">
        <thead>
          <tr>
            <th className="mem-name-col">任务</th>
            {MEMORY_DAYS.map((d) => <th key={d}>第{d}天</th>)}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  )

  return (
    <div className="page">
      <header className="page-header">
        <button className="page-back" onClick={onClose}>‹ 返回</button>
        <h1>🧠 记忆中心</h1>
        <span className="page-back placeholder" />
      </header>

      <div className="mem-tabs">
        <button
          className={`mem-tab${tab === 'kp' ? ' active' : ''}`}
          onClick={() => setTab('kp')}
        >
          📌 知识点
        </button>
        <button
          className={`mem-tab${tab === 'tasks' ? ' active' : ''}`}
          onClick={() => setTab('tasks')}
        >
          🔁 任务记忆
        </button>
      </div>

      {tab === 'kp' ? (
        <KnowledgePoints />
      ) : loading ? (
        <div className="empty-state"><div className="empty-emoji">⏳</div><p>加载中…</p></div>
      ) : groups.length === 0 ? (
        <div className="empty-state">
          <div className="empty-emoji">🧠</div>
          <p>还没有记忆曲线任务</p>
          <span>在后台添加任务时开启记忆曲线吧～</span>
        </div>
      ) : (
        <div className="mem-page-body">
          <section className="mem-card">
            <div className="mem-section-title">进行中（{active.length}）</div>
            {active.length === 0
              ? <div className="empty-mini">都复习完啦，太棒了！🎉</div>
              : <Table rows={active.map((g) => renderRow(g, false))} />}
          </section>

          {(recentDone.length > 0 || restDone.length > 0) && (
            <section className="mem-card done-card">
              <div className="mem-section-title">
                ✅ 已全部完成（{recentDone.length + restDone.length}）
              </div>
              <Table rows={recentDone.map((g) => renderRow(g, true))} />

              {restDone.length > 0 && (
                <>
                  {expanded && <Table rows={restDone.map((g) => renderRow(g, true))} />}
                  <button
                    className="mem-expand-btn"
                    onClick={() => setExpanded((v) => !v)}
                  >
                    {expanded ? '收起' : `展开全部（还有 ${restDone.length} 个）`}
                  </button>
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
