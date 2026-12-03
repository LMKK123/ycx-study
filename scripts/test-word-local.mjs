import assert from 'node:assert/strict'
import { applyDailyWordAnswer, appendGroupRetries, isPendingDailyWordQuestion, passedWordIds, prepareWordDay, wordStudyRounds } from '../src/lib/dailyWordPractice.js'
import { WORD_KNOWLEDGE_VERSION, WORD_KNOWLEDGE_PARAMETERS, initialWordDayProgress, observeWordDay, observeWordKnowledge, forgetWordKnowledge } from '../src/lib/wordKnowledge.js'
import { scheduleWordObservation } from '../src/lib/twoPassWords.js'

const words = ['borrow','museum','science','forest'].map((spelling,n)=>({id:`w${n}`,spelling,chinese:['借用','博物馆','科学','森林'][n]}))
function exercise(sequence, date='2026-10-08', state={days:{}}) {
  const scores=[]
  const questions=sequence.map((correct,n)=>({id:`${n===0?'q':'cloze-q'}-${date}-${n}`,wordId:'w0',word:words[0],sessionId:`session-${date}`,position:n,
    options:['right','wrong','other','last'],correctIndex:0,selectedIndex:null}))
  for(let n=0;n<sequence.length;n++) {
    const q=questions[n]
    const command={practiceVersion:WORD_KNOWLEDGE_VERSION, date,user:'test',mode:'learn',question:q,
      previousQuestions:questions,firstQuestionId:questions[0].id,firstAnswer:questions[0],selectedIndex:sequence[n]?0:1,
      answeredAt:new Date(`${date}T10:00:${String(n).padStart(2,'0')}+08:00`).toISOString()}
    const result=applyDailyWordAnswer(state,command)
    Object.assign(q,result.answer)
    scores.push(Number(result.progress.score.toFixed(1)))
    const before=JSON.stringify(state)
    applyDailyWordAnswer(state,command)
    assert.equal(JSON.stringify(state),before,'Replay must not update BKT or FSRS twice')
  }
  return {state,scores,questions,progress:state.days[date].wordProgress.w0}
}
const allCorrect=exercise([true,true,true,true])
assert.deepEqual(allCorrect.scores,[47.4,80,94.3,98.5])
assert.equal(allCorrect.progress.passed,true)
const missed=exercise([true,false,true,true,true,true])
assert.deepEqual(missed.scores,[47.4,47.4,80,94.3,98.5,99.6])
assert.equal(missed.state.wordKnowledge.w0.lastStudyDate,'2026-10-08')
assert.equal(missed.state.days['2026-10-08'].wordResults.w0.state.review_count,1)
assert.equal(missed.state.days['2026-10-08'].wordResults.w0.state.lapse_count,1)
assert.equal(Object.keys(missed.state.days['2026-10-08'].wordEvents).length,6,'Every observation is logged')
assert.equal(missed.state.wordMemory.w0.reps,6)
const nextDay=exercise([true,true],'2026-10-09',structuredClone(missed.state))
assert.deepEqual(nextDay.scores,[93.4,98.3])
assert.equal(nextDay.progress.passed,true)
assert.equal(nextDay.state.days['2026-10-09'].wordResults.w0.state.review_count,2)
const firstReview=exercise([true],'2026-10-09',structuredClone(missed.state))
assert.equal(firstReview.progress.reviewDay,true)
assert.equal(firstReview.progress.passed,true,'A correct first answer on a later study day passes below 95%')
assert.equal(firstReview.progress.score<95,true,'Passing does not inflate the actual knowledge estimate')
assert.equal(firstReview.state.wordMemory.w0.reps,missed.state.wordMemory.w0.reps+1,'Passing adds only the actual FSRS observation')
const firstReviewMiss=exercise([false,true],'2026-10-09',structuredClone(missed.state))
assert.equal(firstReviewMiss.progress.passed,false,'After a wrong first answer, the next correct answer still needs 95%')
const nextDayMiss=exercise([false,true,true,true],'2026-10-09',structuredClone(missed.state))
assert.deepEqual(nextDayMiss.scores,[79.7,93.4,98.3,99.6])
assert.equal(nextDayMiss.state.days['2026-10-09'].wordResults.w0.state.lapse_count,2)
assert.equal(nextDayMiss.state.days['2026-10-09'].wordResults.w0.state.next_review_date,'2026-10-10')
assert.equal(exercise([true],'2026-10-11',structuredClone(nextDayMiss.state)).progress.passed,true,'The shortcut is available again on each later study day')
assert.equal(exercise([true],'2026-11-08',structuredClone(missed.state)).progress.passed,true,'Long gaps still allow a correct first review to pass')
assert.equal(exercise([true],'2026-10-09',exercise([false]).state).progress.passed,true,'Previously encountered words qualify even if day one was unfinished')
const openedOnly={days:{'2026-10-08':{wordProgress:{w0:initialWordDayProgress({days:{}},'w0','2026-10-08')}}}}
assert.equal(exercise([true],'2026-10-09',openedOnly).progress.passed,false,'Opening or prefetching a word is not a first encounter')
assert.equal(exercise([true],'2026-10-08',structuredClone(missed.state)).progress.reviewDay,false,'Repeating on the first learning day is not a review day')
const reset=structuredClone(missed.state)
reset.wordKnowledgeResetAt={w0:'2026-10-08T03:00:00.000Z'}
assert.equal(exercise([true],'2026-10-09',reset).progress.passed,false,'Reset words cannot use pre-reset encounters')
const legacy={first_learned_at:'2026-10-07T02:00:00.000Z',last_review_at:'2026-10-08T02:00:00.000Z'}
assert.equal(observeWordDay(initialWordDayProgress({days:{}},'w0','2026-10-09',undefined,legacy),true,false).passed,true,'Existing memory rows qualify without local BKT history')
const beforeCutoff={last_review_at:new Date(2026,9,9,3,59).toISOString()}
assert.equal(initialWordDayProgress({days:{}},'w0','2026-10-09',undefined,beforeCutoff).reviewDay,true,'Review eligibility uses the 04:00 learning-day boundary')
const afterCutoff={last_review_at:new Date(2026,9,9,4,0).toISOString()}
assert.equal(initialWordDayProgress({days:{}},'w0','2026-10-09',undefined,afterCutoff).reviewDay,false)
const fourWrong=exercise([false,false,false,false])
assert.equal(fourWrong.progress.passed,false)
assert.deepEqual(fourWrong.scores,[20,20,20,20], 'Repeated errors do not change daily progress')
assert.equal(fourWrong.progress.prior,.2, 'Repeated errors do not change the next attempt starting point')
assert.equal(fourWrong.progress.errors,4, 'Errors remain in review history')
const passedThenWrong=exercise([true,true,true,true,false])
assert.equal(passedThenWrong.progress.passed,true, 'An error cannot revoke completion')
assert.equal(passedThenWrong.progress.score,allCorrect.progress.score)
assert.equal(passedThenWrong.progress.prior,allCorrect.progress.prior)
assert.equal(passedThenWrong.progress.errors,1)
assert.deepEqual(passedWordIds(passedThenWrong.state.days['2026-10-08']),['w0'])
assert.equal(fourWrong.state.days['2026-10-08'].wordResults.w0.state.lapse_count,1,'Lapses count days, not retry probes')
assert.ok(fourWrong.progress.posterior>0)
assert.equal(forgetWordKnowledge({prior:.8,lastStudyDate:'2026-10-08'},'2026-10-10'),.8*.8**2)
assert.equal(forgetWordKnowledge({prior:.8,lastStudyDate:'2026-10-08'},'2026-10-08'),.8,'No same-day decay')
assert.equal(forgetWordKnowledge({prior:.8,lastStudyDate:'2026-10-08'},'2026-10-07'),.8,'Old outbox does not add negative elapsed days')
assert.ok(observeWordKnowledge(.5,true).posterior>.5)
assert.ok(observeWordKnowledge(.5,false).posterior<.5)
assert.equal(WORD_KNOWLEDGE_PARAMETERS.passThreshold,.95)
const twoProbes=exercise([true,true])
const splitWords = Array.from({length:11}, (_, n) => ({id:`split-${n}`,spelling:`word${n}`,chinese:`词义${n}`}))
const splitSession = {id:'split-session', questions:splitWords.map((word,n) => ({id:`split-q-${n}`,wordId:word.id,word,position:n,selectedIndex:n<5 ? 0 : null}))}
const splitDay = {wordProgress:Object.fromEntries(splitWords.slice(0,5).map(word => [word.id,{...twoProbes.progress,passed:false}]))}
const splitRounds = wordStudyRounds(splitSession)
assert.deepEqual(splitRounds.map(round=>round.length),[5,6])
const firstIds = splitRounds[0].map(word=>word.id)
const firstRetry = appendGroupRetries(splitSession,splitDay,firstIds)
assert.equal(firstRetry.questions.length,16,'The first five retry before studying the next six')
assert.deepEqual(firstRetry.questions.slice(11).map(q=>q.wordId),firstIds)
assert.equal(appendGroupRetries(firstRetry,splitDay,firstIds),firstRetry,'Do not duplicate unfinished round retries')
assert.ok(firstRetry.questions.slice(11).every(q=>q.position>10),'Retry positions remain unique in the full group')
const passedFirst = {wordProgress:Object.fromEntries(firstIds.map(id=>[id,{passed:true}]))}
assert.equal(appendGroupRetries(splitSession,passedFirst,firstIds),splitSession,'Passed first round is ready for matching while six words remain')
assert.deepEqual(wordStudyRounds({...splitSession,questions:firstRetry.questions}).map(round=>round.map(word=>word.id)),splitRounds.map(round=>round.map(word=>word.id)),'Retries never change round membership')
const session={id:'session-2026-10-08',practiceState:twoProbes.state,questions:twoProbes.questions}
assert.equal(appendGroupRetries(session,twoProbes.state.days['2026-10-08']).questions.length,3,'All-correct but unpassed word repeats')
assert.equal(appendGroupRetries({...session,questions:session.questions.map(q=>({...q,selectedIndex:null}))},twoProbes.state.days['2026-10-08']).questions.length,2,'Only append at group end')
assert.equal(passedWordIds(twoProbes.state.days['2026-10-08']).length,0)
assert.equal(passedWordIds(allCorrect.state.days['2026-10-08']).length,1)
const reviewDay=firstReview.state.days['2026-10-09']
const skipped={id:'cloze-review-w0',wordId:'w0',word:words[0],selectedIndex:null}
assert.equal(isPendingDailyWordQuestion(skipped,reviewDay),false,'Do not test the passed review word again in the second pass')
const reviewSession={id:'review',questions:[...firstReview.questions,skipped]}
assert.equal(appendGroupRetries(reviewSession,reviewDay),reviewSession,'Skipped second-pass questions do not generate retries')
const mixedDay={wordProgress:{w0:firstReview.progress,w1:{...twoProbes.progress,firstSeen:true,secondSeen:true}}}
const mixedSession={id:'mixed',questions:[...reviewSession.questions,{id:'cloze-w1',wordId:'w1',word:words[1],selectedIndex:0,isCorrect:true}]}
const mixedRetry=appendGroupRetries(mixedSession,mixedDay)
assert.equal(mixedRetry.questions.length,mixedSession.questions.length+1,'Skipped reviews must not block retries for other words')
assert.equal(mixedRetry.questions.at(-1).wordId,'w1')
assert.equal(isPendingDailyWordQuestion(mixedRetry.questions.at(-1),mixedDay),true)
const upgrade=structuredClone(firstReview.state)
delete upgrade.days['2026-10-09'].wordProgress.w0.passRule
upgrade.days['2026-10-09'].wordProgress.w0.passed=false
const upgraded=prepareWordDay(upgrade,'2026-10-09','w0',firstReview.questions)
assert.equal(upgraded.passed,true,'Refresh upgrades unfinished existing BKT progress using the actual first answer')
assert.equal(upgraded.lastAnsweredAt,firstReview.progress.lastAnsweredAt)
assert.equal(isPendingDailyWordQuestion(skipped,upgrade.days['2026-10-09']),false,'Refresh keeps remaining review questions skipped')
const old={days:{'2026-10-08':{wordProgress:{w0:{score:50,passed:false}},wordAnswers:{old:{selectedIndex:0,isCorrect:true,answeredAt:'2026-10-08T01:00:00Z'}}}}}
const migrated=prepareWordDay(old,'2026-10-08','w0',[{id:'old',wordId:'w0',position:0}])
assert.equal(Number(migrated.score.toFixed(1)),47.4,'Old 50 points are recomputed from evidence')
const completed={days:{'2026-10-08':{wordProgress:{w0:{score:100,passed:true}}}}}
assert.equal(prepareWordDay(completed,'2026-10-08','w0',[]).passed,true,'Do not revoke already earned legacy completion')
// The pure FSRS result is the actual memory state: no custom pass bonus.
const finalEvent=missed.state.days['2026-10-08'].wordResults.w0
const direct=scheduleWordObservation(finalEvent.log.state_before ? missed.state.days['2026-10-08'].wordEvents[missed.questions[4].id].log.state_after.fsrs : null,
  finalEvent.log.state_before,true,1,new Date(finalEvent.log.answered_at))
assert.equal(direct.card.stability,finalEvent.log.state_after.fsrs.stability)
// Study day still changes at 04:00, including FSRS counts and due dates.
const cutoff=scheduleWordObservation(null,{learner_id:'test',word_id:'boundary'},true,0,new Date(2026,9,9,3,59))
assert.equal(cutoff.state.next_review_date,'2026-10-09')
// Delayed answers keep their history without replacing a later memory snapshot.
for (const current of [allCorrect, nextDay]) {
  const state=structuredClone(current.state)
  const memory=structuredClone(state.wordMemory.w0)
  const latest=structuredClone(state.days['2026-10-08'].wordResults.w0)
  const q={id:'late-answer',wordId:'w0',sessionId:'late-group',position:0,options:['right','wrong'],correctIndex:0}
  applyDailyWordAnswer(state,{practiceVersion:WORD_KNOWLEDGE_VERSION,question:q,date:'2026-10-08',user:'test',mode:'learn',
    selectedIndex:0,answeredAt:'2026-10-08T01:59:00.000Z',previousQuestions:[]})
  assert.deepEqual(state.wordMemory.w0,memory,'Late answers cannot roll back FSRS')
  assert.deepEqual(state.days['2026-10-08'].wordResults.w0,latest,'Latest daily result stays current')
  assert.equal(state.days['2026-10-08'].wordAnswers['late-answer'].selectedIndex,0,'Keep the actual late answer')
  assert.equal(state.wordKnowledge.w0.lastStudyDate,current.state.wordKnowledge.w0.lastStudyDate)
  assert.equal(state.wordKnowledge.w0.lastAnsweredAt,current.state.wordKnowledge.w0.lastAnsweredAt)
}
console.log('Passed BKT: first-day 95%, later-day first-answer pass, wrong-first fallback, mixed-group skips, refresh upgrade, resets, 04:00 boundary, forgetting, idempotency and native FSRS updates.')
