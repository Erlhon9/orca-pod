import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { relayAccepted, relayTool } from './relay'
import type { Snapshot } from './model'

const snap = () => ({ workspaces: { w: { name: '작업', repo: 'repo', agents: [
  { key: 'claude-key', type: 'claude', terminal: 'term_claude', state: 'idle', lastMessage: '답', surface: 'terminal' },
  { key: 'codex-key', type: 'codex', terminal: 'term_codex', state: 'working', lastMessage: '', surface: 'terminal' },
  { key: 'chat-key', type: 'codex', terminal: null, state: 'idle', lastMessage: '답', prompt: '요청', surface: 'chat' },
  { key: 'shell-key', type: 'shell', terminal: 'term_shell', state: 'idle', lastMessage: '' },
  { key: 'done-key', type: 'claude', terminal: 'term_done', state: 'done', lastMessage: '' },
  { key: 'gemini-key', type: 'gemini', terminal: 'term_gemini', state: 'idle', lastMessage: '', surface: 'terminal' }
] } } }) as unknown as Snapshot

test('실제 중첩 터미널·채팅 영수증은 접수만 판정하고 일반 성공 응답은 접수로 보지 않는다',()=>{
  assert.equal(relayAccepted({ok:true,result:{send:{accepted:true,prompt:{stages:['input_accepted']}}}}),true)
  assert.equal(relayAccepted({ok:true,result:{status:'accepted',receipt:{delivery:'admitted_queued'}}}),true)
  for(const receipt of [null,{ok:true},{result:{status:'done'}},{result:{send:{accepted:false}}}])assert.equal(relayAccepted(receipt),false)
})

test('공급자와 무관하게 정확한 키의 터미널로 보내고 제출 영수증을 보존한다', async () => {
  const calls: string[][] = []
  const receipt = { accepted: true, stage: 'input_accepted', requestId: 'request-1' }
  const deps = { snapshot: async () => snap(), cli: async (args: string[]) => { calls.push(args); return receipt } }
  for (const key of ['claude-key', 'codex-key', 'gemini-key']) {
    assert.deepEqual(await relayTool(deps, 'pod_send_session', { key, text: '-지시; $(echo hi)' }), receipt)
  }
  assert.deepEqual(calls[0], ['terminal', 'send', '--terminal', 'term_claude', '--text=-지시; $(echo hi)', '--enter', '--wait-submit', '5'])
  assert.equal(calls[1][3], 'term_codex')
  assert.equal(calls[2][3], 'term_gemini')
})

test('지도에 없는 키·중복 키·셸·끝난 세션·대화창에는 보내지 않는다', async () => {
  let sends = 0
  const deps = { snapshot: async () => snap(), cli: async () => { sends++; return {} } }
  for (const key of ['unknown', 'shell-key', 'done-key', 'chat-key']) {
    await assert.rejects(() => relayTool(deps, 'pod_send_session', { key, text: '전달' }))
  }
  const duplicate = snap()
  duplicate.workspaces.w.agents.push(duplicate.workspaces.w.agents[0])
  await assert.rejects(() => relayTool({ ...deps, snapshot: async () => duplicate }, 'pod_send_session', { key: 'claude-key', text: '전달' }))
  assert.equal(sends, 0)
})

test('목록에 전달 가능 여부를 표시하고 대화창 조회는 최근 요청·답변만 반환한다', async () => {
  const deps = { snapshot: async () => snap(), cli: async () => { throw new Error('실행되면 안 됨') } }
  const list = await relayTool(deps, 'pod_sessions', {}) as any[]
  assert.equal(list.find(a => a.key === 'chat-key').canSend, false)
  assert.equal(list.find(a => a.key === 'claude-key').canSend, true)
  assert.equal(list.some(a => a.key === 'done-key'), true)
  assert.equal(list.find(a => a.key === 'done-key').canSend, false)
  assert.equal(list.find(a => a.key === 'done-key').workspaceStatus, 'todo')
  const chat = await relayTool(deps, 'pod_read_session', { key: 'chat-key' }) as any
  assert.equal(chat.lastMessage, '답')
  assert.equal(chat.prompt, '요청')
})

test('전송 오류는 자동 재시도하지 않는다', async () => {
  let sends = 0
  await assert.rejects(() => relayTool({ snapshot: async () => snap(), cli: async () => { sends++; throw new Error('timeout') } }, 'pod_send_session', { key: 'claude-key', text: '전달' }))
  assert.equal(sends, 1)
})

test('canSend가 거짓인 완료 업무·권한·구조화 질문은 도구를 직접 호출해도 전송하지 않는다',async()=>{
  for(const mode of ['completed','blocked','question']){
    const source=snap(),work=source.workspaces.w,agent=work.agents[0];let sends=0
    if(mode==='completed')work.status='completed'
    if(mode==='blocked')agent.state='blocked'
    if(mode==='question')agent.tool={name:'AskUserQuestion',input:'{}'}
    const deps={snapshot:async()=>source,cli:async()=>{sends++;return {accepted:true}}}
    const list=await relayTool(deps,'pod_sessions',{}) as any[]
    assert.equal(list.find(row=>row.key===agent.key).canSend,false)
    await assert.rejects(()=>relayTool(deps,'pod_send_session',{key:agent.key,text:'직접 입력'}))
    assert.equal(sends,0)
  }
})

test('리마인드 변경은 명시 대화에서만 허용하고 읽기 전용 브리핑과 중단된 요청은 저장하지 않는다',async()=>{
  let changes=0,cliCalls=0
  const deps={snapshot:async()=>snap(),cli:async()=>{cliCalls++;return{}},reminders:async(_input:unknown,_snap:Snapshot,change:boolean)=>{if(change)changes++;return {items:[]}}}
  assert.deepEqual(await relayTool({...deps,readOnly:true},'pod_reminders',{}),{items:[]})
  await assert.rejects(()=>relayTool({...deps,readOnly:true},'pod_reminder_change',{action:'pin'}))
  await assert.rejects(()=>relayTool({...deps,active:()=>false},'pod_reminder_change',{action:'pin'}))
  await assert.rejects(()=>relayTool(deps,'pod_reminders',{command:'bad'}))
  await relayTool(deps,'pod_reminder_change',{action:'pin',workspaceId:'w',sessionKey:'chat-key',title:'Review'})
  assert.equal(changes,1);assert.equal(cliCalls,0)
})

test('선택 범위 밖의 리마인드는 모델 조회에서 제외하고 변경도 거절한다',async()=>{
  let changes=0
  const view={items:[{id:'one',workspaceId:'w'}],upcoming:[{id:'two',workspaceId:'other'}],dismissed:[]}
  const deps={snapshot:async()=>snap(),cli:async()=>({}),reminderWorkspaceIds:['w'],reminders:async(_input:unknown,_snapshot:Snapshot,change:boolean)=>{if(change)changes++;return view}}
  const result=await relayTool(deps,'pod_reminders',{}) as any
  assert.equal(result.items.length,1);assert.equal(result.upcoming.length,0)
  await assert.rejects(()=>relayTool(deps,'pod_reminder_change',{action:'pin',workspaceId:'other'}))
  await assert.rejects(()=>relayTool(deps,'pod_reminder_change',{action:'dismiss',id:'two'}))
  assert.equal(changes,0)
})

test('조회 전용 브리핑은 세션을 읽을 수 있지만 지시 전달 도구는 실행하지 못한다', async () => {
  let calls = 0
  const deps = { readOnly: true, snapshot: async () => snap(), cli: async () => { calls++; return {} } }
  const read = await relayTool(deps, 'pod_read_session', { key: 'chat-key' }) as any
  assert.equal(read.lastMessage, '답')
  const sessions=await relayTool(deps,'pod_sessions',{}) as any[]
  assert.equal(sessions.some(session=>session.canSend),false)
  await assert.rejects(() => relayTool(deps, 'pod_send_session', { key: 'claude-key', text: 'Send' }))
  assert.equal(calls, 0)
})

test('입력에 명령·파일 경로를 섞거나 터미널 핸들을 변조해도 실행하지 않는다', async () => {
  let calls = 0
  const deps = { snapshot: async () => snap(), cli: async () => { calls++; return {} } }
  for (const input of [null, [], { key: 'claude-key', text: 'Review', command: 'blocked' }, { key: 'claude-key', text: '' }, { key: 'claude-key', text: 'x'.repeat(20_001) }]) {
    await assert.rejects(() => relayTool(deps, 'pod_send_session', input))
  }
  await assert.rejects(() => relayTool(deps, 'pod_sessions', { path: '/private' }))
  const invalid = snap()
  invalid.workspaces.w.agents[0].terminal = '--all'
  await assert.rejects(() => relayTool({ ...deps, snapshot: async () => invalid }, 'pod_send_session', { key: 'claude-key', text: 'Review' }))
  assert.equal(calls, 0)
})

test('조회 대기 중 관제가 중단되면 뒤늦게 전송하지 않는다', async () => {
  let resolve!: (value: Snapshot) => void
  let active = true
  let calls = 0
  const pending = relayTool({ active: () => active, snapshot: () => new Promise(done => { resolve = done }), cli: async () => { calls++; return {} } }, 'pod_send_session', { key: 'claude-key', text: 'Review' })
  active = false
  resolve(snap())
  await assert.rejects(() => pending)
  assert.equal(calls, 0)
})

test('검증된 Orca 채팅 주소로 읽고 보내며 paneKey에서 주소를 추측하지 않는다',async()=>{
  const source=snap(),chat=source.workspaces.w.agents.find(a=>a.key==='chat-key')!
  chat.orcaSessionId='3540ecf3-47c3-4876-b825-81bf5d6b3595'
  const calls:string[][]=[],receipts:any[]=[]
  const deps={snapshot:async()=>source,cli:async(args:string[])=>{calls.push(args);return {result:{status:'accepted',receipt:{requestId:'request-1',delivery:'queued'}}}},beforeSend:async()=>{},afterSend:async(...args:any[])=>{receipts.push(args)}}
  const list=await relayTool(deps,'pod_sessions',{}) as any[]
  assert.equal(list.find(a=>a.key==='chat-key').canSend,true)
  await relayTool(deps,'pod_read_session',{key:'chat-key'})
  assert.deepEqual(calls[0],['agent','read','--id','orca_session_id:'+chat.orcaSessionId,'--limit','12'])
  const text='Use option A; $(do-not-execute)'
  await relayTool(deps,'pod_send_session',{key:'chat-key',text})
  assert.deepEqual(calls[1],['agent','send','--id','orca_session_id:'+chat.orcaSessionId,'--text='+text])
  assert.equal(receipts[0][2],false)
  chat.orcaSessionId='--all'
  await assert.rejects(()=>relayTool(deps,'pod_send_session',{key:'chat-key',text}))
  assert.equal(calls.length,2)
})

test('판단 목록은 읽기 전용 브리핑에서 읽되 변경하지 못하고 저장 실패 전에 전송하지 않는다',async()=>{
  let changed=0,sends=0
  const deps={readOnly:true,snapshot:async()=>snap(),cli:async()=>{sends++;return {}},attention:async(_input:any,_snap:any,change:boolean)=>{if(change)changed++;return {current:null}}}
  assert.deepEqual(await relayTool(deps,'pod_attention',{}),{current:null})
  await assert.rejects(()=>relayTool(deps,'pod_attention_change',{id:'a',action:'dismiss'}))
  await assert.rejects(()=>relayTool(deps,'pod_attention',{path:'/private'}))
  await assert.rejects(()=>relayTool({...deps,readOnly:false,beforeSend:async()=>{throw new Error('storage unavailable')}},'pod_send_session',{key:'claude-key',text:'Continue'}))
  assert.equal(changed,0);assert.equal(sends,0)
})

test('전송 중 예외는 불명확 상태로 기록하고 한 번만 실행한다',async()=>{
  let calls=0;const outcomes:boolean[]=[]
  await assert.rejects(()=>relayTool({snapshot:async()=>snap(),cli:async()=>{calls++;throw new Error('lost receipt')},afterSend:async(_key,_receipt,failed)=>{outcomes.push(failed)}},'pod_send_session',{key:'claude-key',text:'Continue'}))
  assert.equal(calls,1);assert.deepEqual(outcomes,[true])
})

test('터미널도 Orca 주소로 원문을 읽되 전송은 검증된 터미널 핸들을 사용한다',async()=>{
  const source=snap(),terminal=source.workspaces.w.agents[0],calls:string[][]=[]
  terminal.orcaSessionId='3540ecf3-47c3-4876-b825-81bf5d6b3595'
  const deps={snapshot:async()=>source,cli:async(args:string[])=>{calls.push(args);return {result:{entries:[],state:'working'}}}}
  await relayTool(deps,'pod_read_session',{key:terminal.key})
  assert.deepEqual(calls[0],['agent','read','--id','orca_session_id:'+terminal.orcaSessionId,'--limit','12'])
  await relayTool(deps,'pod_send_session',{key:terminal.key,text:'Continue'})
  assert.equal(calls[1][0],'terminal');assert.equal(calls[1][3],'term_claude')
  terminal.state='done'
  await relayTool(deps,'pod_read_session',{key:terminal.key})
  await assert.rejects(()=>relayTool(deps,'pod_send_session',{key:terminal.key,text:'Continue'}))
  assert.equal(calls.length,3)
})

test('공식 원문 읽기 실패는 빈 대화나 다른 화면으로 대체하지 않는다',async()=>{
  const source=snap(),terminal=source.workspaces.w.agents[0]
  terminal.orcaSessionId='3540ecf3-47c3-4876-b825-81bf5d6b3595'
  let calls=0
  await assert.rejects(()=>relayTool({snapshot:async()=>source,cli:async()=>{calls++;throw new Error('transcript unavailable')}},'pod_read_session',{key:terminal.key}))
  assert.equal(calls,1)
})

test('작업 계획은 읽기 전용 쓰기·취소·선택 범위 밖 대상을 거절하고 CLI를 실행하지 않는다',async()=>{
 const {GamesRepository}=await import('./games'),{workFingerprint}=await import('./work-memory');let stored:unknown=null,calls=0;const repo=new GamesRepository({get:async()=>stored,set:async(_k,v)=>{stored=structuredClone(v)}}),source=snap();source.workspaces.w.id='w';source.workspaces.w.branch='feature';source.workspaces.w.status='in-progress';source.workspaces.other={...source.workspaces.w,id:'other'};
 const deps={snapshot:async()=>source,cli:async()=>{calls++;return {}},historyWorkspaceIds:['w'],workPlan:async(input:unknown,s:any,change:boolean)=>change?repo.plan(input,s):repo.view()};
 const view=await relayTool(deps,'pod_work_plan',{}) as any;assert.equal(view.workspaces.length,1);assert.equal(view.workspaces[0].workspaceId,'w');
 const item={workspaceId:'other',sourceVersion:workFingerprint(source.workspaces.other),minutes:10,reason:'Source',rank:0};await assert.rejects(()=>relayTool(deps,'pod_work_plan',{items:[item]}));await assert.rejects(()=>relayTool({...deps,readOnly:true},'pod_work_plan',{items:[{...item,workspaceId:'w'}]}));await assert.rejects(()=>relayTool({...deps,active:()=>false},'pod_work_plan',{}));assert.equal(calls,0);assert.equal(stored,null)
})
