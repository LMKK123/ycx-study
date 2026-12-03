export default function Avatar({ username, src, className = '' }) {
  return <span className={`study-avatar ${className}`} aria-hidden="true">
    {src ? <img src={src} alt="" /> : <span>{username?.slice(0, 1).toUpperCase() || '?'}</span>}
  </span>
}
