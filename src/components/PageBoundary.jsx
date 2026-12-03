import { Component, useEffect, useState } from 'react'

export function LoadingNotice() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 15000)
    return () => clearTimeout(timer)
  }, [])
  return <main className="startup-screen"><section className="startup-card" role="status">
    <h1>蛋仔学习派对</h1>
    <p>{slow ? '网络连接较慢，仍在加载。可以继续等待，或刷新重试。' : '正在打开学习岛…'}</p>
    <button onClick={() => window.location.reload()}>刷新重试</button>
  </section></main>
}

export class PageBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) { console.error('Study page failed to load:', error) }
  render() {
    if (!this.state.failed) return this.props.children
    return <main className="startup-screen"><section className="startup-card" role="alert">
      <h1>页面暂时没能打开</h1>
      <p>请检查网络后刷新重试。如果仍然打不开，可以换个浏览器或网络再试。</p>
      <button onClick={() => window.location.reload()}>刷新重试</button>
    </section></main>
  }
}
