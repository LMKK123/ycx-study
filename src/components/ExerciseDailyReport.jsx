import TranslationAnswer from './TranslationAnswer.jsx'
import { useState } from 'react'
import { EXERCISE_TYPES } from '../lib/exerciseTypes'
import ExerciseRecordingAnswer from './ExerciseRecordingAnswer'
import './ExerciseDailyReport.css'

const time = value => value ? new Date(value).toLocaleTimeString('zh-CN', { hour12: false }) : '—'

export default function ExerciseDailyReport({ report }) {
  const [moduleId, setModuleId] = useState('')
  const [filter, setFilter] = useState('全部')
  const rows = report.rows.filter(q => (!moduleId || q.setId === moduleId) &&
    (filter === '全部' || (filter === '有错题' ? q.answers.some(a => !a.is_correct) : q.status === filter)))
  return <div className="exercise-daily-report">
    <div className="exercise-report-summary">
      <div><strong>{report.completed}/{report.required}</strong><span>当日安排已过关</span></div>
      <div><strong>{report.pending}</strong><span>安排待完成</span></div>
      <div><strong>{report.uniqueAnswered}</strong><span>实际作答题数（去重）</span></div>
      <div><strong>{report.firstAccuracy == null ? '—' : `${report.firstAccuracy}%`}</strong><span>首答正确率</span></div>
      <div><strong>{report.wrongQuestions}</strong><span>当天出错题数</span></div>
      <div><strong>{report.deferred}</strong><span>已推延</span></div>
    </div>
    <p className="exercise-report-note">首答正确率按每题当天第一次作答计算；重复巩固计入作答次数，录音题不计入正确率。首次作答 {time(report.firstAnsweredAt)}，最近作答 {time(report.lastAnsweredAt)}。安排完成数包含新题和复习题。</p>
    <div className="exercise-report-modules" aria-label="模块日报">{report.modules.map(module => <article key={module.id}>
      <strong>{module.name}</strong><p>已过关 {module.completed} / {module.total} 题</p>
      <small>待完成 {module.pending} · 推延 {module.deferred} · 作答 {module.attempts} 次 · 错误 {module.errors} 次</small>
    </article>)}</div>
    <div className="exercise-report-filters">
      <label>模块<select aria-label="报告模块" value={moduleId} onChange={e => setModuleId(e.target.value)}><option value="">全部模块</option>{report.modules.map(module => <option key={module.id} value={module.id}>{module.name}</option>)}</select></label>
      <label>题目状态<select aria-label="报告题目状态" value={filter} onChange={e => setFilter(e.target.value)}>{['全部', '未开始', '巩固中', '已过关', '有错题', '已推延'].map(value => <option key={value}>{value}</option>)}</select></label>
      <span>共 {rows.length} 道题</span>
    </div>
    <div className="exercise-report-questions">{rows.map(q => <details key={q.id} className="exercise-report-question">
      <summary><span><small>{q.setName} · {q.kind} · {EXERCISE_TYPES[q.questionType]?.label || '习题'}{q.archived ? ' · 已归档' : ''}</small><strong>{q.stem}</strong></span><span>{q.status}<small>作答 {q.answers.length} 次{q.questionType !== 'recording' && ` · 答对 ${q.correctCount} 次`}</small></span></summary>
      <div className="exercise-report-question-body">
        {q.context && <p>{q.context}</p>}
        {!!q.options?.length && <ol type="A">{q.options.map((option, i) => <li key={i}>{option}</li>)}</ol>}
        <p><b>{q.questionType === 'recording' ? '录音说明：' : '正确答案：'}</b>{q.correctText}</p>
        <p><b>解析：</b>{q.explanation || '暂无解析，可在题库编排中补充。'}</p>
        <p><b>当日掌握：</b>{q.progress?.passed ? '已过关' : `${(q.progress?.score ?? 20).toFixed(1)}%`}{q.deferredTo && ` · 推延至 ${q.deferredTo}`}</p>
        {q.answers.length ? <ol className="exercise-report-answer-history" aria-label="本题当日作答过程">{q.answers.map((answer, i) => <li key={answer.id || i}>
          <div><b>第 {i + 1} 次 · {q.questionType === 'recording' ? '已提交录音' : answer.is_correct ? '正确' : '错误'}</b><span>{time(answer.answered_at)} · {['mistakes', 'daily_review'].includes(answer.mode) ? '错题复习' : '普通练习'}</span></div>
          {q.questionType === 'recording' ? <ExerciseRecordingAnswer value={answer.text_answer} /> : q.questionType === 'translation' ? <TranslationAnswer value={answer.text_answer} /> : <p>孩子的答案：{answer.selectedText}</p>}
        </li>)}</ol> : <p>当天尚未作答。</p>}
      </div>
    </details>)}</div>
    {!rows.length && <div className="exercise-admin-empty">{report.rows.length ? '没有符合筛选条件的题目。' : '这一天暂无已保存的练习安排或答题记录。'}</div>}
  </div>
}
