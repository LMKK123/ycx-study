import { lazy, useCallback, useEffect, useRef, useState } from 'react'
import Login from './components/Login'
import './index.css'
import './kids-colorful.css'
import './learning-layout.css'
import './learning-theme.css'
import './management.css'
import './home-theme.css'
import './classroom.css'

const Admin = lazy(() => import('./components/Admin'))
const FlowerCelebration = lazy(() => import('./components/FlowerCelebration'))
const WordCenter = lazy(() => import('./components/LearningWords'))
const DailyHome = lazy(() => import('./components/DailyHome'))
const RazReader = lazy(() => import('./components/RazReader'))
const CollectionRoom = lazy(() => import('./components/CollectionRoom'))
const ExerciseCenter = lazy(() => import('./components/ExerciseCenter'))
const ClassroomExercises = lazy(() => import('./components/ClassroomExercises'))
const StudentConsole = lazy(() => import('./components/StudentConsole'))
import { getCurrentUser, logout, getAdminUser, saveSession, exitAdminMode, stopActingAsStudent, getGrowthToken, activateRememberedAccount, clearActiveSession } from './lib/auth'
import { getTasks } from './store/tasks'
import { getFlower } from './store/flowers'
import { getGrowth } from './store/growth'
import { startIdlePolling } from './lib/idlePolling'
import {
  toKey,
  fromKey,
  prettyDate,
  isSameDay,
  addDays,
  getStudyDate,
  msUntilNextStudyDay
} from './utils/date'

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => getCurrentUser())
  const [adminUser, setAdminUser] = useState(() => getAdminUser())
  const [wordStudyPrepared, setWordStudyPrepared] = useState(false)
  const [cloudAuthenticated, setCloudAuthenticated] = useState(() => !!getGrowthToken())
  const [today, setToday] = useState(() => getStudyDate())
  const [selectedDate, setSelectedDate] = useState(() => getStudyDate())
  const [showAdmin, setShowAdmin] = useState(false)
  const [adminStartTab, setAdminStartTab] = useState('tasks')
  const [page, setPage] = useState('home')
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(false)
  const [wordStartMode, setWordStartMode] = useState(null)
  const [exerciseStartMode, setExerciseStartMode] = useState('practice')
  const [celebration, setCelebration] = useState(null)
  // Which date already played its celebration, so re-loads of the same day
  // (e.g. after uploading a photo) don't replay it.
  const celebratedKeyRef = useRef(null)
  const yesterdayCheckedRef = useRef(false)
  const loadedDateRef = useRef(null)

  const dateKey = toKey(selectedDate)

  useEffect(() => {
    if (!currentUser || !cloudAuthenticated) return
    let active = true
    const sync = () => { if (active) void import('./store/translationOutbox.js').then(module => { if (active) return module.retryTranslations() }).catch(() => {}) }
    sync()
    window.addEventListener('online', sync)
    return () => { active = false; window.removeEventListener('online', sync) }
  }, [currentUser, cloudAuthenticated])

  useEffect(() => {
    const requireLogin = () => setCloudAuthenticated(false)
    window.addEventListener('study-growth-login-required', requireLogin)
    return () => window.removeEventListener('study-growth-login-required', requireLogin)
  }, [])

  useEffect(() => {
    let active = true
    if (!currentUser) {
      setWordStudyPrepared(false)
      return () => { active = false }
    }
    setWordStudyPrepared(false)
    void import('./store/dailyLearning').then(module => module.prepareWordStudyForCurrentAccount()).then(() => {
      if (active) setWordStudyPrepared(true)
    }).catch(error => {
      if (!active) return
      setWordStudyPrepared(true)
      alert(`单词学习准备失败：${error?.message || error}`)
    })
    return () => { active = false }
  }, [currentUser])

  useEffect(() => {
    if (!currentUser || adminUser || !cloudAuthenticated) return
    const sync = () => {
      if (document.visibilityState === 'hidden' || getCurrentUser() !== currentUser) return
      getGrowth().catch(() => {}) // Keep the local snapshot; retry after reconnection.
    }
    return startIdlePolling(sync)
  }, [currentUser, adminUser, cloudAuthenticated])

  // Keep an open page aligned with the 04:00 study-day boundary. If the
  // parent was viewing "today", move it forward automatically; leave a
  // deliberately selected historical date alone.
  useEffect(() => {
    let timer
    const scheduleRollover = () => {
      timer = setTimeout(() => {
        const nextToday = getStudyDate()
        if (isSameDay(nextToday, today)) {
          scheduleRollover()
          return
        }
        yesterdayCheckedRef.current = false
        setSelectedDate((selected) => isSameDay(selected, today) ? nextToday : selected)
        setToday(nextToday)
      }, msUntilNextStudyDay() + 250)
    }
    scheduleRollover()
    return () => clearTimeout(timer)
  }, [today])

  const load = useCallback(async () => {
    const requestedUser = getCurrentUser()
    // Keep the current page stable during same-day saves. A blocking loading
    // state is only useful for the first visit or when switching dates.
    const showLoading = loadedDateRef.current !== dateKey
    if (showLoading) {
      setLoading(true)
    }
    try {
      const [list, flower] = await Promise.all([
        getTasks(dateKey),
        getFlower(dateKey).catch(() => false)
      ])
      if (getCurrentUser() !== requestedUser) return
      setTasks(list)
      if (flower && celebratedKeyRef.current !== dateKey) {
        celebratedKeyRef.current = dateKey
        const isTodayKey = dateKey === toKey(today)
        setCelebration({
          title: '获得小红花啦！',
          subtitle: isTodayKey
            ? '今天的表现得到了表扬，太棒啦，继续加油鸭～'
            : `${prettyDate(fromKey(dateKey))} 的表现得到了表扬，太厉害啦～`
        })
      } else if (!flower && celebratedKeyRef.current !== dateKey) {
        // Landing on a non-flower day re-arms the celebration for the next visit.
        celebratedKeyRef.current = null
      }
    } catch (err) {
      if (getCurrentUser() !== requestedUser) return
      console.error(err)
      alert('加载失败，请检查网络或 CloudBase 配置：' + (err?.message || err))
    } finally {
      if (getCurrentUser() === requestedUser) {
        loadedDateRef.current = dateKey
        if (showLoading) setLoading(false)
      }
    }
  }, [dateKey, today])

  useEffect(() => {
    if (currentUser && wordStudyPrepared) load()
  }, [currentUser, load, wordStudyPrepared])

  // On first entry: if yesterday earned a flower, celebrate it too
  // (the current day's own celebration takes priority if both exist).
  useEffect(() => {
    if (!currentUser || yesterdayCheckedRef.current) return
    yesterdayCheckedRef.current = true
    const yesterday = addDays(today, -1)
    getFlower(toKey(yesterday))
      .then((has) => {
        if (!has) return
        setCelebration((cur) => cur || {
          title: '昨天收到小红花！',
          subtitle: `${prettyDate(yesterday)} 的表现超棒，被奖励了一朵小红花，今天也要加油哦～`
        })
      })
      .catch(() => {})
  }, [currentUser, today])

  if (!cloudAuthenticated || (!currentUser && !adminUser)) {
    return <Login initialUsername={adminUser || currentUser || ''} cloudUpgrade={!!(adminUser || currentUser)} onSuccess={async (account, isAdmin) => {
      setCloudAuthenticated(true)
      if (isAdmin) { setAdminUser(account); setCurrentUser(null); await stopActingAsStudent() }
      else { setAdminUser(null); setCurrentUser(account); setPage('home') }
    }} />
  }

  if (!currentUser && adminUser) {
    return (
      <StudentConsole
        adminUser={adminUser}
        onStudySelf={async () => {
          try { await saveSession(adminUser) } catch (e) { alert(e.message); return }
          loadedDateRef.current = null
          yesterdayCheckedRef.current = false
          celebratedKeyRef.current = null
          setTasks([])
          setSelectedDate(getStudyDate())
          setPage('home')
          setShowAdmin(false)
          setCurrentUser(adminUser)
        }}
        onSwitchAccount={async (account) => { try { await activateRememberedAccount(account); window.location.reload() } catch (e) { alert(e.message) } }}
        onAddAccount={async () => { try { await clearActiveSession(); window.location.reload() } catch (e) { alert(e.message) } }}
        onActAs={async (student) => {
          // Impersonate the student: every data layer keys off the session
          // user, so the whole app switches to this student at once.
          try { await saveSession(student) } catch (e) { alert(e.message); return }
          yesterdayCheckedRef.current = false
          loadedDateRef.current = null
          celebratedKeyRef.current = null
          setTasks([])
          setSelectedDate(getStudyDate())
          setPage('home')
          setShowAdmin(false)
          setCurrentUser(student)
        }}
        onExit={async () => {
          try { await exitAdminMode() } catch (e) { alert(e.message); return }
          setAdminUser(null)
        }}
      />
    )
  }

  if (!currentUser) {
    return (
      <Login
        onSuccess={(account, isAdmin) => (isAdmin ? setAdminUser(account) : setCurrentUser(account))}
      />
    )
  }

  if (!wordStudyPrepared) return <div role="status" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>正在准备单词学习…</div>

  if (page === 'reader') return <RazReader username={currentUser} onClose={() => setPage('home')} />

  if (page === 'collection') return <CollectionRoom onClose={() => { setPage('home'); load() }} />
  if (page === 'classroom') return <ClassroomExercises dateKey={dateKey} onClose={() => { setPage('home'); load() }} onImport={() => { setPage('home'); setAdminStartTab('classroom'); setShowAdmin(true) }} />

  if (page === 'words') {
    return (
      <WordCenter
        key={dateKey}
        dateKey={dateKey}
        initialMode={wordStartMode}
        onClose={() => { setWordStartMode(null); setPage('home'); load() }}
      />
    )
  }

  if (page === 'exercises') {
    return (
      <ExerciseCenter
        key={dateKey}
        dateKey={dateKey}
        initialMode={exerciseStartMode}
        onClose={() => { setPage('home'); load() }}
      />
    )
  }

  const shiftWeek = (dir) => setSelectedDate((d) => addDays(d, dir * 7))

  return <DailyHome key={`${adminUser || ''}:${currentUser}`}
    username={currentUser} adminUser={adminUser} dateKey={dateKey}
    selectedDate={selectedDate} today={today} tasks={tasks} loading={loading}
    onSelectDate={setSelectedDate} onShiftWeek={shiftWeek} onRefresh={load}
    onWords={(mode) => { setWordStartMode(mode); setPage('words') }}
    onExercises={() => { setExerciseStartMode('practice'); setPage('exercises') }}
    onClassroom={() => setPage('classroom')}
    onClassroomImport={() => { setAdminStartTab('classroom'); setShowAdmin(true) }}
    onReader={() => setPage('reader')}
    onCollection={() => setPage('collection')}
    onAdmin={() => { setAdminStartTab('tasks'); setShowAdmin(true) }}
    onSwitchAccount={async (account) => { try { await activateRememberedAccount(account); window.location.reload() } catch (e) { alert(e.message) } }}
    onAddAccount={async () => { try { await clearActiveSession(); window.location.reload() } catch (e) { alert(e.message) } }}
    onLogout={async () => { try { await logout() } catch (e) { alert(e.message); return }; loadedDateRef.current = null; yesterdayCheckedRef.current = false; celebratedKeyRef.current = null; setTasks([]); setCurrentUser(null) }}
    onAdminReturn={async () => { try { await stopActingAsStudent() } catch (e) { alert(e.message); return }; loadedDateRef.current = null; yesterdayCheckedRef.current = false; celebratedKeyRef.current = null; setTasks([]); setCurrentUser(null) }}
  >
    {showAdmin && <Admin today={today} username={currentUser} initialTab={adminStartTab} onClose={() => setShowAdmin(false)} onChanged={load} />}
    {celebration && <FlowerCelebration title={celebration.title} subtitle={celebration.subtitle} onClose={() => setCelebration(null)} />}
  </DailyHome>
}
