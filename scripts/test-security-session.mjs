import assert from 'node:assert/strict'
import {withStudySession} from '../src/lib/sessionFetch.js'
const rows=new Map()
const storage={getItem:key=>rows.get(key)||null}
const calls=[]
const request=withStudySession(async(input,init)=>{calls.push({input,init});return new Response('{}')},'isolated-test',storage)
const origin='https://isolated-test.api.tcloudbasegateway.com'
const student='a'.repeat(64),admin='b'.repeat(64)
rows.set('study-helper-session','student')
rows.set('study-growth-session:student',JSON.stringify({token:student,expires_at:'2099-01-01'}))
await request(origin+'/v1/rdb/rest/tasks',{headers:{Authorization:'Bearer public-key'}})
assert.equal(calls.at(-1).init.headers.get('X-Csrfcode'),'study-v1.'+student)
assert.equal(calls.at(-1).init.headers.get('Authorization'),'Bearer public-key')
rows.set('study-helper-admin-session','teacher')
rows.set('study-growth-session:teacher',JSON.stringify({token:admin,expires_at:'2099-01-01'}))
await request(origin+'/v1/rdb/rest/tasks')
assert.equal(calls.at(-1).init.headers.get('X-Csrfcode'),'study-v1.'+admin,'Admin credentials authorize acting on student data')
await request('https://example.com/file')
assert.equal(calls.at(-1).init.headers,undefined,'Application session must never leak to other origins')
rows.delete('study-helper-admin-session')
rows.set('study-growth-session:student',JSON.stringify({token:student,expires_at:'2000-01-01'}))
await request(origin+'/v1/rdb/rest/tasks')
assert.equal(calls.at(-1).init.headers.get('X-Csrfcode'),null)
rows.set('study-growth-session:student','broken')
await request(origin+'/v1/rdb/rest/tasks')
assert.equal(calls.at(-1).init.headers.get('X-Csrfcode'),null)
console.log('PASS: valid session, administrator acting, expired/malformed sessions, preserved public authorization, and cross-origin credential isolation.')

