import { getWeekDates, toKey, weekdayLabel, isSameDay } from '../utils/date'

export default function DateSelector({ selectedDate, today, onSelect, onShiftWeek }) {
  const week = getWeekDates(selectedDate)

  return (
    <div className="date-selector">
      <div className="week-nav">
        <button className="week-arrow" onClick={() => onShiftWeek(-1)} aria-label="上一周">‹</button>
        <span className="week-title">
          {week[0].getMonth() + 1}月 · 第{Math.ceil((week[0].getDate()) / 7)}周
        </span>
        <button className="week-arrow" onClick={() => onShiftWeek(1)} aria-label="下一周">›</button>
      </div>

      <div className="week-strip">
        {week.map((d) => {
          const selected = isSameDay(d, selectedDate)
          const isToday = isSameDay(d, today)
          return (
            <button
              key={toKey(d)}
              className={`day-cell ${selected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
              onClick={() => onSelect(d)}
            >
              <span className="day-week">{weekdayLabel(d)}</span>
              <span className="day-num">{d.getDate()}</span>
              {isToday && <span className="today-dot" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
