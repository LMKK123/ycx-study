import Avatar from './Avatar'

export default function StudyProfileCard({ member, username, avatar, own = false, onClose }) {
  return <div className={`classmate-card ${own ? 'own-study-card' : ''}`}>
    <Avatar username={member?.username || username} src={avatar === undefined ? member?.avatar : avatar} />
    <div>
      <small>{own ? '我的名片' : '同桌名片'}</small>
      <h3>{member?.username || username}</h3>
      {member ? <>
        <p>今天背了 {member.words_today} 个单词，完成 {member.exercises_today} 道习题</p>
        <div><span><b>{member.words_total}</b>累计背过的单词</span><span><b>{member.checkin_days}</b>连续打卡天数</span></div>
      </> : <p>学习数据暂未获取</p>}
    </div>
    {onClose && <button type="button" onClick={onClose} aria-label="关闭同桌名片">×</button>}
  </div>
}
