import { browserStorage } from './lib/browserStorage.js'
import React from 'react'
import ReactDOM from 'react-dom/client'
import Startup from './Startup.jsx'
import { PageBoundary, LoadingNotice } from './components/PageBoundary.jsx'

const root = ReactDOM.createRoot(document.getElementById('root'))
root.render(<LoadingNotice />)
browserStorage.ready().then(() => root.render(
  <React.StrictMode><PageBoundary><Startup /></PageBoundary></React.StrictMode>
)).catch(error => root.render(
  <main className="startup-screen"><section className="startup-card" role="alert"><h1>本机学习记录暂时无法读取</h1><p>{error.message}</p><p>请保留网站数据，刷新重试。</p><button onClick={() => location.reload()}>刷新重试</button></section></main>
))
