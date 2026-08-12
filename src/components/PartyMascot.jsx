export default function PartyMascot({ className = '' }) {
  return (
    <div className={`party-mascot character-lineup ${className}`.trim()} aria-hidden="true">
      <span className="lineup-spark lineup-spark-one">✦</span>
      <span className="lineup-spark lineup-spark-two">★</span>
      <figure className="character-sticker character-pink">
        <span className="character-tag">领航员</span>
        <img src="/characters/pink-guide.png" alt="" />
      </figure>
      <figure className="character-sticker character-duo">
        <span className="character-tag">搭档</span>
        <img src="/characters/party-duo.png" alt="" />
      </figure>
    </div>
  )
}
