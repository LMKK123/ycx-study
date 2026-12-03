import { lazy, Suspense, useState } from 'react'
import Login from './components/Login'
import { getCurrentUser, getAdminUser, getGrowthToken } from './lib/auth'
import { LoadingNotice } from './components/PageBoundary'

// A fresh browser only downloads the login UI. Study modules and the cloud
// client are fetched after the user signs in (or restores a valid session).
const StudyApp = lazy(() => import('./App'))

export default function Startup() {
  const [account] = useState(() => getAdminUser() || getCurrentUser() || '')
  const [entered, setEntered] = useState(() => !!account && !!getGrowthToken())

  if (!entered) return <Login initialUsername={account} cloudUpgrade={!!account} onSuccess={() => setEntered(true)} />

  return <Suspense fallback={<LoadingNotice />}><StudyApp /></Suspense>
}
