import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectDueWords } from '../src/lib/wordScheduling.js'
import { toStudyKey } from '../src/utils/date.js'

const require = createRequire(import.meta.url)
const { PGlite } = require(process.env.STUDY_PGLITE_PATH || join(tmpdir(), 'study-word-loading-db/node_modules/@electric-sql/pglite'))
const db = new PGlite()
const date = toStudyKey(), now = new Date()
const setup = await readFile(new URL('../supabase_setup.sql', import.meta.url), 'utf8')
const migration = await readFile(new URL('../supabase_word_loading.sql', import.meta.url), 'utf8')
try {
  await db.exec(`create role anon; create role authenticated;
    create table public.app_users(username text primary key);
    create table public.study_growth(user_id text primary key, revision integer not null, data jsonb not null, updated_at timestamptz default now());
    create function public.require_growth_session(p_user text, p_token text) returns void language plpgsql as $$
      begin if p_token is distinct from 'test-' || p_user then raise exception 'Unauthorized' using errcode='28000'; end if; end; $$;`)
  for (const name of ['word_books', 'words', 'learner_word_states', 'word_quiz_sessions', 'word_quiz_questions', 'word_review_logs']) {
    const statement = setup.match(new RegExp(`create table if not exists public\\.${name} \\([\\s\\S]*?\\n\\);`))?.[0]
    assert(statement, `Missing schema: ${name}`)
    await db.exec(statement)
  }
  await db.exec(migration)
  await db.exec(`insert into app_users values ('test'), ('other');
    insert into word_books(id,user_id,name,active) values ('book','test','Test',true),('disabled','test','Disabled',false),('other-book','other','Other',true);
    insert into words(id,user_id,book_id,spelling,normalized_spelling,chinese,source_order)
      select 'w' || n,'test','book','term' || n,'term' || n,'词' || n,n from generate_series(0,2999) n;
    insert into words(id,user_id,book_id,spelling,normalized_spelling,chinese) values
      ('foreign','other','other-book','foreign','foreign','其他'),('hidden','test','disabled','hidden','hidden','停用');`)
  // Include future reviews older than 21 days, paused/mastered, null last-review and ties.
  const states = Array.from({ length: 1200 }, (_, n) => {
    const last = new Date(now.getTime() - (n % 42) * 86400000)
    return { learner_id: 'test', word_id: `w${n}`, status: n % 9 === 0 ? 'paused' : n % 13 === 0 ? 'mastered' : 'review',
      difficulty: 5, halflife_days: n % 31 === 0 ? 0 : (n % 65) / 2,
      last_review_at: n % 37 === 0 ? null : last.toISOString(),
      next_review_date: toStudyKey(new Date(now.getTime() + (n % 6 === 0 ? 35 : -1) * 86400000)),
      review_count: n % 20, lapse_count: 0 }
  })
  await db.query(`insert into learner_word_states(learner_id,word_id,status,difficulty,halflife_days,last_review_at,next_review_date,review_count,lapse_count)
    select learner_id,word_id,status,difficulty,halflife_days,last_review_at,next_review_date,review_count,lapse_count
    from jsonb_to_recordset($1::jsonb) as s(learner_id text,word_id text,status text,difficulty float8,halflife_days float8,last_review_at timestamptz,next_review_date text,review_count integer,lapse_count integer)`, [JSON.stringify(states)])
  const expected = selectDueWords(Array.from({length: 3000}, (_, n) => ({ id: `w${n}`, sourceOrder: n })), states, date, Date.now())
  const candidates = (await db.query('select public.get_daily_word_candidates($1,$2,$3,$4) result', ['test','test-test',date,['w2999','foreign','hidden']])).rows[0].result
  assert.deepEqual(candidates.review_ids, expected.slice(0,55).map(w => w.id), 'SQL preserves JS familiarity, recall and cap ordering')
  assert.equal(candidates.review_total, expected.length)
  assert.equal(candidates.new_ids.length, 55)
  assert(candidates.words.some(w => w.id === 'w2999'), 'Saved plan words outside the candidate slice are included')
  assert(candidates.words.length <= 111, '3000-word library returns only bounded candidates and required words')
  assert(!candidates.words.some(w => ['foreign','hidden'].includes(w.id)))
  await assert.rejects(db.query('select public.get_daily_word_candidates($1,$2,$3,$4)', ['other','test-test',date,[]]), /Unauthorized/)
  await assert.rejects(db.query('select public.get_daily_word_candidates($1,$2,$3,$4)', ['test','test-test',date,Array(111).fill('w1')]), /Invalid daily/)

  // Exercise the server-side ceiling separately, including a long interval
  // that must survive the former +21-day / -20-day predicates.
  await db.exec(`insert into app_users values ('cap-test');
    insert into word_books(id,user_id,name,active) values ('cap-book','cap-test','Long intervals',true);
    insert into words(id,user_id,book_id,spelling,normalized_spelling,chinese) values
      ('long-future','cap-test','cap-book','future','future','未来'),
      ('beyond-cap','cap-test','cap-book','ceiling','ceiling','上限');
    insert into learner_word_states(learner_id,word_id,status,last_review_at,next_review_date,review_count,halflife_days) values
      ('cap-test','long-future','review',now()-interval '40 days',(current_date+60)::text,10,1000),
      ('cap-test','beyond-cap','review',now()-interval '1000 days',(current_date+2000)::text,10,1000);`)
  const longCandidates = (await db.query('select public.get_daily_word_candidates($1,$2,$3,$4) result', ['cap-test','test-cap-test',date,[]])).rows[0].result
  assert.deepEqual(longCandidates.review_ids, ['beyond-cap'], 'SQL preserves valid long intervals and enforces the 999-day ceiling')

  const ids = Array.from({length:23}, (_, n) => `w${2000+n}`)
  const plan = { ids, newIds: ids, groups: [], policy: 'familiarity-first-v1' }
  const profile = { days: { [date]: { wordPlan: plan } }, inventory: { keep: { count: 2 } } }
  await db.query('insert into study_growth(user_id, revision, data) values ($1,1,$2)', ['test', JSON.stringify(profile)])
  const questions = (session, wordIds) => wordIds.flatMap((id, n) => {
    const number = Number(id.slice(1)), options = [`term${number}`,'option a','option b','option c']
    return [
      {id: `question-${session}-${id}`, session_id:session, word_id:id, position:n, options:[`词${number}`,'错误'],correct_option:0},
      {id: `cloze-${session}-${id}`, session_id:session, word_id:id, position:wordIds.length+n, options,correct_option:0,
        choice:{options,correctIndex:0,promptType:'chinese_sentence_english_choice',sentenceContext:null}}
    ]
  })
  const call = (group, wordIds, qs, token = 'test-test') => db.query('select public.start_daily_word_group($1,$2,$3,$4,$5,$6) result',
    ['test',token,date,group,wordIds,JSON.stringify(qs)])
  const first = `daily-${crypto.randomUUID()}`, second = `daily-${crypto.randomUUID()}`
  const result = (await call(0,ids.slice(0,11),questions(first,ids.slice(0,11)))).rows[0].result
  assert.equal(result.session.id, first)
  assert.equal(result.session.questions.length, 22)
  assert.equal(result.growth.revision, 2)
  assert.equal(Object.keys(result.growth.data.days[date].wordChoices).length,11)
  assert.equal(result.growth.data.inventory.keep.count,2)
  const replay = (await call(0,ids.slice(0,11),questions(second,ids.slice(0,11)))).rows[0].result
  assert.equal(replay.session.id,first, 'A replay or competing device reuses the winning group')
  assert.equal(replay.growth.revision,2)
  const broken = questions(second,ids.slice(11,22))
  broken[0].id = result.session.questions[0].id // Fail after the session insert.
  await assert.rejects(call(1,ids.slice(11,22),broken), /duplicate key/)
  assert.equal((await db.query('select count(*)::int n from word_quiz_sessions')).rows[0].n,1,'Failed inserts roll back the session')
  assert.equal((await db.query('select revision from study_growth')).rows[0].revision,2,'Failed inserts preserve the profile revision')
  await assert.rejects(call(1,['foreign'],questions(second,['foreign'])), /Daily plan changed/)
  await assert.rejects(call(1,ids.slice(11,22),questions(second,ids.slice(11,22)),'test-other'), /Unauthorized/)
  const next = (await call(1,ids.slice(11,22),questions(second,ids.slice(11,22)).filter(q => !q.id.startsWith('cloze-')))).rows[0].result
  assert.equal(next.session.id,second)
  assert.equal(next.growth.revision,3)
  assert.equal(next.session.questions.length,11, 'Recognition-only groups are accepted')
  const single = `daily-${crypto.randomUUID()}`
  const last = (await call(2,ids.slice(22),questions(single,ids.slice(22)).filter(q => !q.id.startsWith('cloze-')))).rows[0].result
  assert.equal(last.session.questions.length,1, 'A final single word needs only its recognition question')
  // The actual public API role can call only the guarded entry points.
  await db.exec('set role anon')
  assert.equal((await call(0,ids.slice(0,11),[])).rows[0].result.session.id,first)
  await assert.rejects(db.query('select * from study_growth'), /permission denied/)
  await assert.rejects(db.query("select study_word_private.session_payload('test',$1,'{}')",[first]), /permission denied/)
  console.log(`Database passed: 3000 words -> ${candidates.words.length} returned; identical queue policy; token/ownership checks; atomic creation; replay reuse; rollback; revision protection and anon privileges.`)
} finally { await db.close() }
