import assert from 'node:assert/strict'
import { growthChanges } from '../src/lib/wordAnswerSync.js'
const before = { days: {'2020-01-01':{history:'x'.repeat(100000)},today:{wordAnswers:{q1:{selectedIndex:0}}}}, inventory:{kept:1}, list:[1,2], obsolete:true }
const after = structuredClone(before)
after.days.today.wordAnswers.q2={selectedIndex:1}
after.wordMemory={apple:{reps:1}}
after.list.push(3)
delete after.obsolete
const changes=growthChanges(before,after)
assert(JSON.stringify(changes).length<400,'Old history must not be sent again')
const rebuilt=structuredClone(before)
for(const change of changes){let parent=rebuilt;for(const key of change.path.slice(0,-1))parent=parent[key];if(change.remove)delete parent[change.path.at(-1)];else parent[change.path.at(-1)]=change.value}
assert.deepEqual(rebuilt,after)
assert.deepEqual(growthChanges(after,structuredClone(after)),[],'Replay does not manufacture changes')
assert.deepEqual(growthChanges({}, {days:{today:{wordAnswers:{q:{selectedIndex:0}}}}}),[{path:['days'],value:{today:{wordAnswers:{q:{selectedIndex:0}}}}}],'New parents must be created atomically')
console.log('PASS: answer-only changes, absent parents, arrays, deletion, unchanged history and idempotent replay.')
