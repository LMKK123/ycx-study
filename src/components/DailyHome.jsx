import { useEffect, useState } from 'react'
import DateSelector from './DateSelector'
import AccountSwitcher from './AccountSwitcher'
import WordSpark from './WordSpark'
import ClassmateSidebar from './ClassmateSidebar'
import useStudyRoom from '../hooks/useStudyRoom'
import TaskItem from './TaskItem'
import CloudSyncStatus from './CloudSyncStatus'
import { getLearningStatus } from '../store/dailyLearning'
import { getGrowth, syncDailyRewards, availableTickets, REWARDS, getStorageMode } from '../store/growth'
import { prettyDate, weekdayLabel, toStudyKey } from '../utils/date'

function LearningIcon({ kind }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind === 'words' ? <><path d="M12 5v15M12 5C9 3 5 3 2 4v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z"/><path d="m5 8 4 1m6 0 4-1M5 12l4 1m6 0 4-1"/></> : kind === 'reader' ? <><path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1V6Z M12 6c3-2 7-2 10-1v6M12 20v-7"/><path d="m17 14-3 2v3l3 2v-7Z M20 15a4 4 0 0 1 0 5"/></> : kind === 'exercises' ? <><rect x="5" y="4" width="14" height="18" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="m8 12 2 2 5-5M8 18h8"/></> : <><path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14Z M4 14l5 5M13 21h8"/></>}
  </svg>
}

function EntryArrow() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>
}

function VocabularyArt() {
  return <svg className="study-desk-art" viewBox="0 0 220 210" fill="none" aria-hidden="true" focusable="false">
    <circle cx="114" cy="110" r="84" stroke="#8bb4cf" strokeDasharray="2 7"/>
    <g transform="rotate(12 121 106)">
      <rect x="59" y="28" width="124" height="160" rx="9" fill="#91b8d1"/>
      <path d="M76 49h72M76 57h49" stroke="#d5e7f2" strokeWidth="2"/>
    </g>
    <g transform="rotate(-9 100 113)">
      <rect x="38" y="36" width="125" height="162" rx="9" fill="#29475b" fillOpacity=".24"/>
      <rect x="34" y="30" width="125" height="162" rx="9" fill="#f5f8fa"/>
      <path d="M48 47h29M48 160h94M48 168h58" stroke="#bfd1dd" strokeWidth="2"/>
      <text x="48" y="122" fill="#3d6682" fontFamily="Georgia, serif" fontSize="66">Aa</text>
      <text x="49" y="144" fill="#687e8d" fontFamily="Arial, sans-serif" fontSize="9" letterSpacing="2">A LITTLE, EVERY DAY</text>
      <path d="M125 30v31l9-6 9 6V30" fill="#D7B879"/>
    </g>
    <circle cx="177" cy="158" r="22" fill="#D7B879"/>
    <path d="m168 158 6 6 12-13" stroke="#3d6682" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="M29 21v12m-6-6h12M190 62v10m-5-5h10" stroke="#a9c9de" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
}

export function LearningEntry({ module, stats, pending, error, isToday }) {
  const featured = module.id === 'words'
  const failed = !pending && Boolean(stats?.error || error)
  const complete = !pending && !failed && Boolean(stats?.progress?.complete)
  const completed = stats?.progress?.completed || 0
  const total = stats?.progress?.total || 0
  const hasProgress = !pending && !failed && total > 0
  const progress = hasProgress ? Math.min(100, Math.max(0, completed / total * 100)) : 0
  const actionLabel = module.id === 'reader' ? '开始点读' : !isToday ? '仅限当天学习' : failed ? '重新进入' : complete ? '再次进入' : `${!pending && completed ? '继续' : '开始'}${module.verb}`
  const status = module.id === 'reader' ? '选一本喜欢的，听和读。' : pending ? '开始今日份的学习吧！' : failed ? '进度暂时无法读取 · 进入重试' : complete ? module.id === 'exercises' ? '今日已完成所有练习 ✓' : '今日已完成 ✓' : hasProgress ? '已完成' : '按自己的节奏来'
  const state = pending ? 'loading' : failed ? 'error' : complete ? 'complete' : 'ready'

  return <button
    type="button"
    className={`study-entry study-entry--${module.id}`}
    data-state={state}
    disabled={!isToday && module.id !== 'reader'}
    onClick={module.action}
    aria-labelledby={`study-title-${module.id} study-action-${module.id}`}
    aria-describedby={`study-description-${module.id} study-status-${module.id}`}
  >
    <span className="study-entry-topline"><span className="study-entry-index">{module.number} / {module.label}</span><span className="study-entry-kind">{module.kind}</span></span>
    <span className="study-entry-body">
      <span className="study-entry-copy"><strong id={`study-title-${module.id}`}>{module.title}</strong><span id={`study-description-${module.id}`} className="study-entry-description">{module.description}</span><span className="study-entry-detail">{module.detail}</span></span>
      {featured ? <VocabularyArt/> : <span className="study-entry-icon"><LearningIcon kind={module.id}/></span>}
    </span>
    <span className="study-entry-footer">
      <span id={`study-status-${module.id}`} className="study-entry-status" aria-busy={pending}>
        {hasProgress && <span className="study-entry-count"><b>{completed}</b><span>/ {total} {module.id === 'exercises' ? '题' : '个'}</span></span>}
        {status && <span className="study-entry-status-label">{status}</span>}
      </span>
      <span id={`study-action-${module.id}`} className="study-entry-action">{actionLabel}<EntryArrow/></span>
    </span>
    {hasProgress && <span className="study-entry-progress" aria-hidden="true"><span style={{ width: `${progress}%` }}/></span>}
  </button>
}

export default function DailyHome({ username, adminUser, dateKey, selectedDate, today, tasks, loading, onSelectDate, onShiftWeek, onRefresh, onWords, onExercises, onClassroom, onClassroomImport, onReader, onCollection, onAdmin, onLogout, onAdminReturn, onSwitchAccount, onAddAccount, children }) {
  const [learning, setLearning] = useState(null)
  const [growth, setGrowth] = useState(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(true)
  const studyRoom = useStudyRoom(username, adminUser)
  useEffect(() => {
    let alive=true;setRefreshing(true);setError('');setLearning(null)
    if(loading) return ()=>{alive=false}
    ;(async()=>{
      const status=await getLearningStatus(dateKey)
      if(!alive)return
      setLearning(status)
      await syncDailyRewards(dateKey,{tasks,...Object.fromEntries(['words','exercises','course'].map(key=>[key,{required:status[key].required,complete:status[key].progress.complete,error:status[key].error}]))})
      const profile=await getGrowth()
      if(alive)setGrowth(profile)
    })().catch(e=>{if(alive)setError(e.message)}).finally(()=>{if(alive)setRefreshing(false)})
    return ()=>{alive=false}
  },[dateKey,tasks,loading])
  const modules=[
    {id:'words',number:'01',title:'单词认读',label:'VOCABULARY',kind:'每天的积累',description:'认识新词，也和老朋友重逢。',detail:'新词 + 复习 · 每词学两遍',verb:'认读',action:()=>onWords(null)},
    {id:'exercises',number:'02',title:'每日练习',label:'PRACTICE',kind:'学以致用',description:'把学过的知识，变成自己的。',detail:'每日习题 · 错题复习',verb:'练习',action:onExercises},
    {id:'reader',number:'03',title:'绘本点读',label:'RAZ READING',kind:'听原音，读绘本',description:'点一点，听原音，读懂每一页。',detail:'83 本绘本 · 自动朗读 · 录音评分',verb:'点读',action:onReader}
  ]
  // Course assignments still count toward daily progress and rewards inside the word center.
  const taskModules=[modules[0],modules[1],{id:'course',title:'课内默写',action:()=>onWords('course')}]
  const assigned=taskModules.filter(module=>learning?.[module.id]?.required)
  const total=tasks.length+assigned.length
  const completed=tasks.filter(t=>t.completed).length+assigned.filter(m=>learning[m.id].progress.complete).length
  const percent=total?Math.round(completed/total*100):0
  const isToday=dateKey===toStudyKey()
  const rewards=growth?.days[dateKey]?.rewards || {}
  return <div className="daily-home">
    <header className="daily-header"><div className="daily-header-start"><ClassmateSidebar username={username} adminUser={adminUser} room={studyRoom.room} error={studyRoom.error} loading={studyRoom.loading} onRefresh={studyRoom.refresh} /><a className="daily-brand" href="#" onClick={e=>{e.preventDefault();onSelectDate(today)}}><span className="brand-mark"><LearningIcon kind="words"/></span><span>蛋仔学习<small>A LITTLE, EVERY DAY</small></span></a></div><nav aria-label="首页导航"><button onClick={onAdmin}>家长管理</button><WordSpark username={username} today={toStudyKey(today)}/><AccountSwitcher username={username} adminUser={adminUser} onSwitchAccount={onSwitchAccount} onAddAccount={onAddAccount} profile={studyRoom.room?.members?.find(member=>member.username===username)} profileLoading={studyRoom.loading} profileError={studyRoom.error} onRefreshProfile={studyRoom.refresh}/>{adminUser&&<button onClick={onAdminReturn}>返回学生列表</button>}<button className="logout-button" onClick={onLogout}>退出</button></nav></header>
    <main className="daily-main">
      <section className="daily-welcome"><div><span className="eyebrow">{selectedDate.getFullYear()} 年 · {prettyDate(selectedDate)} · {weekdayLabel(selectedDate)}</span><h1>{isToday?'今天，也向前一小步。':'翻开这一天的学习手记。'}</h1><p>不必一下学会很多，认真完成眼前这一件。</p></div><div className="daily-welcome-aside"><CloudSyncStatus username={username}/><div className="daily-date-seal" aria-hidden="true"><span>DAILY NOTES</span><strong>{String(selectedDate.getDate()).padStart(2,'0')}</strong><span>{selectedDate.getMonth()+1} 月 / {weekdayLabel(selectedDate)}</span></div></div></section>
      <section className="learning-desk" aria-labelledby="learning-desk-title">
        <div className="learning-desk-heading"><div><h2 id="learning-desk-title">{isToday?'今天的学习':'这一天的学习'}</h2><span>从一个小目标开始。</span></div>{!isToday && <button type="button" onClick={()=>onSelectDate(today)}>回到今天 <EntryArrow/></button>}<span className="learning-desk-caption">YOUR LEARNING DESK</span></div>
        <div className="learning-desk-grid">
          {modules.map(module => <LearningEntry key={module.id} module={module} stats={learning?.[module.id]} pending={module.id !== 'reader' && !learning?.[module.id] && (loading || refreshing)} error={module.id !== 'reader' && !learning && error} isToday={isToday}/>)}
        </div>
      </section>
      <div className="daily-layout"><section className="daily-task-panel"><div className="panel-heading"><div><span className="eyebrow">DAILY PLAN</span><h2>{isToday?'今日任务':'当日任务'}</h2></div><span className="completion-pill">{loading||refreshing?'整理中…':`${completed} / ${total} 已完成`}</span></div><div className="daily-progress"><i style={{width:`${percent}%`}} /></div><DateSelector selectedDate={selectedDate} today={today} onSelect={onSelectDate} onShiftWeek={onShiftWeek}/><div className="task-panel-date"><strong>{prettyDate(selectedDate)}的安排</strong><span>{total&&completed===total?'全部完成，今天辛苦啦。':'专注眼前这一件就好。'}</span></div>
        {error&&<div className="notice error" role="alert">{error}<button onClick={onRefresh}>重试</button></div>}
        {loading?<div className="empty-note">正在整理任务…</div>:<div className="daily-task-list">{tasks.map(task=><TaskItem key={task.id} task={task} onChange={onRefresh}/>)}{assigned.map(module=>{const stats=learning[module.id];return <button key={module.id} className={`automatic-task ${stats.progress.complete?'done':''}`} onClick={module.action} disabled={!isToday}><span className="automatic-check">{stats.progress.complete?'✓':''}</span><span><strong>{module.title}</strong><small>{stats.progress.completed} / {stats.progress.total} {module.id==='exercises'?'题':'个'} · 练习后自动同步</small></span><span>{stats.progress.complete?'已完成':'去完成 →'}</span></button>})}{!tasks.length&&!assigned.length&&!refreshing&&<div className="empty-note"><span>☀</span><h3>今天还没有安排任务。</h3><p>家长可以在管理台布置任务，开始新的学习日。</p><button onClick={onAdmin}>安排今天的任务 →</button></div>}</div>}
        <div className="task-panel-foot"><span className="small-leaf">✦</span><span>认读、默写、习题进度自动记录，让陪伴更轻松。</span></div>
      </section><aside className="daily-side">
        <button className="collection-teaser" onClick={onCollection}><div className="teaser-heading"><span>MY COLLECTION</span><i>↗</i></div><div className="mini-cabinet" aria-hidden="true">{Array.from({length:12},(_,n)=><span key={n}>{['♜','◈','♧','◷','','♖','✧','','♜','◈','','♧'][n]}</span>)}</div><h2>我的收藏室</h2><p>每一份认真，都值得珍藏。</p><div><span>进入 3D 展厅 →</span><b>{growth?availableTickets(growth).length:0} 次待开启</b></div></button>
        <section className="daily-rewards"><div><span>✧ 今日收藏机会</span><small>每天最多 3 次</small></div>{REWARDS.map(reward=><p key={reward.id}><span>{reward.short}</span><b className={rewards[reward.id]?'earned':''}>{rewards[reward.id]?rewards[reward.id].used?'已开启':'已获得 ✓':'完成后获得'}</b></p>)}<small>全部完成包含当天已安排的课内默写。</small></section>
      </aside></div><footer className="daily-footer"><span>不着急，每一小步都算数。</span><span>{getStorageMode()==='local'?'收藏与课内默写：本机保存':'学习进度与收藏，云端记录'}</span></footer>
      <section className="classroom-home" aria-labelledby="classroom-home-title">
        <div className="classroom-home-copy"><span className="eyebrow">CLASSROOM PRACTICE</span><h2 id="classroom-home-title">上课练习题</h2><p>跟着课堂的节奏，把这一课练扎实。</p><span>独立题库 · 选择与填空 · 预学卡</span></div>
        <div className="classroom-home-actions"><button type="button" className="primary-btn" disabled={!isToday} onClick={onClassroom}>{isToday ? '进入上课练习' : '请回到今天练习'} <EntryArrow/></button><button type="button" className="ghost" onClick={onClassroomImport}>导入 / 管理习题</button></div>
      </section>
    </main>{children}
  </div>
}
