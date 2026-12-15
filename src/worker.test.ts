// 워커의 입력 검증: 빈 값이나 엉뚱한 값은 CLI 를 부르기 전에 거절한다.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { readFile, unlink } from 'node:fs/promises'
import { ATTACH_DIR, cleanTopics, mergeSuggested, pickControlHome, userMessage } from './worker'
import { WATCH_KEY, emptyWatch } from './control-watch'
import { ATTENTION_KEY } from './attention'

test('열린 세션의 새 답변은 인박스로 오고 읽음 뒤에도 업무를 유지하며 자유 입력은 정확히 한 번 전달한다',async()=>{
  let state='working',message='이전 답변';const sent:string[][]=[]
  const cli:typeof main.runCli=async args=>{
    if(args[0]==='agent'&&args[1]==='send'){sent.push(args);return {status:'accepted'}}
    return args[0]==='worktree'?{result:{worktrees:[{worktreeId:'r::/fictional/inbox',repoId:'r',repo:'Example',path:'/fictional/inbox',displayName:'Open work',workspaceStatus:'in-progress',agents:[{paneKey:'structured-agent-session:inbox',orcaSessionId:'00000000-0000-0000-0000-000000000001',agentType:'codex',state,conversationName:'Planning',lastAssistantMessage:message,since:100,updatedAt:101}]}]}}:{result:{terminals:[]}}
  }
  const worker=await mountWorker({default:(orca:any)=>main.default(orca,cli),deactivate:main.deactivate},{host:mockHost({})})
  try{
    assert.equal((await worker.request('pod.inbox.view',{}) as any).unread,0)
    state='idle';message='기획 초안을 준비했습니다. 다음 작업: 화면 흐름을 검토해 주세요.'
    await worker.request('pod.snapshot',{fresh:true})
    const notifications=await worker.request('pod.inbox.view',{}) as any
    assert.equal(notifications.unread,1);assert.equal(notifications.items[0].kind,'reply')
    assert.ok(worker.posts.some(post=>post.event==='pod.inbox.changed'&&(post.payload as any).invalidated===true))
    await worker.request('pod.inbox.change',{id:notifications.items[0].id,read:true})
    const snapshot=await worker.request('pod.snapshot',{}) as any;assert.equal(snapshot.workspaces['r::/fictional/inbox'].status,'in-progress')
    const input={id:'open-work-message',workspaceId:'r::/fictional/inbox',sessionKey:'structured-agent-session:inbox',text:'기획부터 다시 같이 잡아보자'}
    assert.equal((await worker.request('pod.session.send',input) as any).status,'accepted')
    await worker.request('pod.session.send',input);assert.equal(sent.length,1);assert.ok(sent[0].includes('--text='+input.text))
  }finally{await worker.deactivate()}
})

test('전체 세션이 이벤트 한도를 넘어도 작은 변경 신호와 조회로 누락 없이 갱신한다',async()=>{
  const cli:typeof main.runCli=async(args)=>args[0]==='worktree'?{result:{worktrees:[{worktreeId:'r::/fictional/large',repoId:'r',repo:'Example',path:'/fictional/large',displayName:'Large',workspaceStatus:'in-progress',agents:Array.from({length:200},(_,i)=>({paneKey:`structured-agent-session:${i}`,agentType:'codex',state:'working',conversationName:`Session ${i}`,lastAssistantMessage:'X'.repeat(2000),updatedAt:100}))}]}}:{result:{terminals:[]}}
  const worker=await mountWorker({default:(orca:any)=>main.default(orca,cli),deactivate:main.deactivate},{host:mockHost({})})
  try{
    const snapshot=await worker.request('pod.snapshot',{}) as any
    assert.ok(Buffer.byteLength(JSON.stringify(snapshot))>256*1024)
    await worker.emit('workspace.changed',{context:null})
    const deadline=Date.now()+3000
    while(!worker.posts.some(post=>post.event==='pod.changed')&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25))
    const signal=worker.posts.find(post=>post.event==='pod.changed');assert.deepEqual(signal?.payload,{invalidated:true})
    const refreshed=await worker.request('pod.snapshot',{}) as any
    assert.equal(refreshed.workspaces['r::/fictional/large'].agents.length,200)
  }finally{await worker.deactivate()}
})

test('패널이 없어도 저장한 절대 시각에 호스트 알림을 한 번 보내고 영수증을 보존한다',async()=>{
  const host=mockHost({results:{'notifications.show':()=>({delivered:true})}})
  const cli:typeof main.runCli=async(args)=>args[0]==='worktree'?{result:{worktrees:[{worktreeId:'r::/fictional/notify',repoId:'r',repo:'Example',path:'/fictional/notify',displayName:'Notification',workspaceStatus:'in-progress',agents:[]}]}}:{result:{terminals:[]}}
  const worker=await mountWorker({default:(orca:any)=>main.default(orca,cli),deactivate:main.deactivate},{host})
  try{
    const result=await worker.request('pod.reminders.change',{action:'pin',workspaceId:'r::/fictional/notify',sessionKey:null,title:'Fictional test',at:new Date(Date.now()+250).toISOString()}) as any
    assert.equal(result.upcoming[0].notification.state,'scheduled')
    const deadline=Date.now()+3000
    let view:any
    do{await new Promise(resolve=>setTimeout(resolve,25));view=await worker.request('pod.reminders.view',{})}while(view.items[0]?.notification?.state!=='delivered'&&Date.now()<deadline)
    assert.equal(view.items[0]?.notification?.state,'delivered')
    const calls=host.calls.filter(call=>call.method==='notifications.show');assert.equal(calls.length,1);assert.equal((calls[0].params as any).title,'Fictional test')
    const inbox=await worker.request('pod.inbox.view',{}) as any;assert.equal(inbox.items.length,1);assert.equal(inbox.items[0].kind,'reminder');assert.equal(inbox.items[0].title,'Fictional test')
    const disabled=await worker.request('pod.reminders.configure',{notificationsEnabled:false}) as any;assert.equal(disabled.notificationsEnabled,false)
  }finally{await worker.deactivate()}
})

test('리마인드 저장·미루기·조회는 작업 지시나 완료 변경 없이 직렬화 가능한 DTO를 반환한다',async()=>{
  const calls:string[][]=[],host=mockHost({})
  const cli:typeof main.runCli=async(args)=>{calls.push(args);return args[0]==='worktree'?{result:{worktrees:[{worktreeId:'r::/fictional/work',repoId:'r',repo:'Example',path:'/fictional/work',displayName:'Work',workspaceStatus:'in-progress',agents:[{paneKey:'structured-agent-session:a',agentType:'codex',state:'done',conversationName:'Example',lastAssistantMessage:'Known result',updatedAt:Date.now()}]}]}}:{result:{terminals:[]}}}
  const worker=await mountWorker({default:(orca:any)=>main.default(orca,cli),deactivate:main.deactivate},{host})
  try{
    const view=await worker.request('pod.reminders.view',{}) as any
    assert.equal(view.items.length,1)
    const saved=await worker.request('pod.reminders.change',{action:'pin',workspaceId:'r::/fictional/work',sessionKey:'structured-agent-session:a',title:'Review this',minutes:60}) as any
    assert.equal(saved.upcoming.length,1);assert.equal(saved.items.length,0)
    assert.deepEqual(JSON.parse(JSON.stringify(saved)),saved)
    const item=saved.upcoming[0],now=await worker.request('pod.reminders.change',{action:'restore',id:item.id,fingerprint:item.fingerprint}) as any
    assert.equal(now.items.length,1)
    assert.equal(calls.some(args=>['send','set','launch','create'].includes(args[1])),false)
    assert.equal(host.calls.some(call=>/agent.launch|terminal.send/.test(call.method)),false)
  }finally{await worker.deactivate()}
})

test('집중 목록의 다음·보류는 모델 없이 처리하고 오래된 판단에는 전송하지 않는다',async()=>{
  const calls:string[][]=[],host=mockHost({})
  const cli:typeof main.runCli=async(args)=>{
    calls.push(args)
    return args[0]==='worktree'?{result:{worktrees:['a','b'].map(id=>({worktreeId:'r::/fictional/'+id,repoId:'r',repo:'Example',path:'/fictional/'+id,displayName:id,workspaceStatus:'in-progress',agents:[{paneKey:'structured-agent-session:'+id,agentType:'codex',state:'waiting',toolName:'AskUserQuestion',toolInput:JSON.stringify({questions:[{question:'Choose '+id+'?',options:[]}]})}]}))}}:{result:{terminals:[]}}
  }
  const worker=await mountWorker({default:(orca:any)=>main.default(orca,cli),deactivate:main.deactivate},{host})
  try {
    const before=await worker.request('pod.attention.view',{}) as any
    assert.equal(before.items.length,2)
    const result=await worker.request('pod.control.send',{text:'다음',scope:{targets:[],attentionId:before.current.id}}) as any
    assert.equal(result.handled,true);assert.equal(result.sent,false)
    const next=await worker.request('pod.attention.view',{}) as any
    assert.notEqual(next.current.id,before.current.id)
    for(const text of ['다음','이 방향으로 진행해']){
      let failed=false
      try{await worker.request('pod.control.send',{text,scope:{targets:[],attentionId:before.current.id}})}catch{failed=true}
      assert.equal(failed,true)
    }
    await worker.request('pod.control.send',{text:'10분 뒤에',scope:{targets:[],attentionId:next.current.id}})
    const deferred=await worker.request('pod.attention.view',{}) as any
    assert.equal(deferred.snoozed,1)
    assert.equal(calls.some(args=>args.includes('send')||args.includes('launch')),false)
    assert.equal(host.calls.some(call=>/agent.launch|terminal.send|workspace.open/.test(call.method)),false)
    assert.ok(host.calls.some(call=>call.method==='storage.set'&&(call.params as any)?.key===ATTENTION_KEY))
  }finally{await worker.deactivate()}
})

test('개발용 관측기가 호스트 API를 상속해 감싸도 시작과 기록 조회가 동작한다',async()=>{
  const host=mockHost({}),cli:typeof main.runCli=async()=>({result:{worktrees:[],terminals:[]}})
  const worker=await mountWorker({default:(orca:any)=>main.default(Object.create(orca),cli),deactivate:main.deactivate},{host})
  try {
    const snapshot=await worker.request('pod.snapshot',{}) as any
    assert.deepEqual(snapshot.workspaces,{})
    const records=await worker.request('pod.progress.view',{}) as any
    assert.equal(records.error,null)
  } finally {await worker.deactivate()}
})

test('브리핑 준비 중 저장이 실패해도 자동 재시도는 대기하고 수동 재시도만 즉시 허용한다',async()=>{
  const state=emptyWatch();state.settings={intervalMinutes:15,changes:true,scopeMode:'all'}
  let attempts=0,now=Date.UTC(2026,11,8),originalNow=Date.now
  const host=mockHost({storage:{[WATCH_KEY]:state as any},results:{'storage.set':({key}:any)=>{
    if(key===WATCH_KEY){attempts++;throw new Error('storage exceeds the 1024-key limit')}
    return {ok:true}
  }}})
  const cli:typeof main.runCli=async(args)=>args[0]==='worktree'?{result:{worktrees:[{worktreeId:'r::/fictional/w',repoId:'r',repo:'Example',path:'/fictional/w',displayName:'Work',workspaceStatus:'in-progress',agents:[]}]}}:{result:{terminals:[]}}
  Date.now=()=>now
  const worker=await mountWorker({default:(orca:any)=>main.default(orca,cli),deactivate:main.deactivate},{host})
  try {
    const input={scope:{repoId:null,topicKey:null},manual:false}
    const first=await worker.request('pod.control.watch.check',input) as any
    assert.equal(first.reason,'error');assert.equal(attempts,1)
    now+=61_000
    const retry=await worker.request('pod.control.watch.check',input) as any
    assert.equal(retry.reason,'skip');assert.equal(attempts,1)
    let error='';try{await worker.request('pod.control.watch.check',{...input,manual:true})}catch(e){error=(e as Error).message}
    assert.equal(error,'Pod 저장 항목 한도에 도달했습니다');assert.equal(attempts,2)
    assert.equal(host.calls.some(call=>/agent.launch|terminal.send/.test(call.method)),false)
  } finally {Date.now=originalNow;await worker.deactivate()}
})

test('자동 브리핑은 기본 중지이며 주기 설정을 검증하고 설정만으로 모델을 실행하지 않는다', async () => {
  const worker=await mountWorker(main,{host:mockHost({})})
  const result=await worker.request('pod.control.watch.check',{scope:{repoId:null,topicKey:null},manual:false}) as any
  assert.equal(result.started,false)
  assert.equal(result.reason,'disabled')
  const settings=await worker.request('pod.control.watch.configure',{intervalMinutes:5,changes:true,scopeMode:'all'}) as any
  assert.equal(settings.intervalMinutes,5)
  assert.equal(settings.changes,true)
  for(const input of [{intervalMinutes:-1,changes:true},{intervalMinutes:241,changes:true},{intervalMinutes:1.5,changes:true},{intervalMinutes:5,changes:true,command:'not allowed'}] as Record<string,string|number|boolean>[]) {
    let failed=false
    try {await worker.request('pod.control.watch.configure',input)} catch {failed=true}
    assert.equal(failed,true)
  }
  await worker.deactivate()
})

test('빈 메시지는 보내지 않는다', async () => {
  const worker = await mountWorker(main, { host: mockHost({}) })
  let failed = false
  try {
    await worker.request('pod.control.send', { text: '' })
  } catch {
    failed = true
  }
  assert.equal(failed, true)
  await worker.deactivate()
})

test('터미널 핸들이 없으면 중단 신호를 보내지 않는다', async () => {
  const worker = await mountWorker(main, { host: mockHost({}) })
  let failed = false
  try {
    await worker.request('pod.interrupt', { terminal: '' })
  } catch {
    failed = true
  }
  assert.equal(failed, true)
  await worker.deactivate()
})

test('주제 정리: 빈 이름은 버리고 같은 이름은 다른 id 를 준다', () => {
  const out = cleanTopics([
    { name: '결제', keywords: ['결제', ' 결제 ', ''] },
    { name: '' },
    { name: '결제', keywords: [] }
  ])
  assert.equal(out.length, 2)
  assert.deepEqual(out[0].keywords, ['결제'])
  assert.notEqual(out[0].id, out[1].id)
})

test('하위 섹션: 상위 id 는 남기고, 없는 상위·순환은 끊는다', () => {
  const out = cleanTopics([
    { id: 'a', name: '결제', keywords: [] },
    { id: 'b', name: '상품', keywords: [], parent: 'a' },
    { id: 'c', name: '고아', keywords: [], parent: 'zzz' },
    { id: 'd', name: '순환1', keywords: [], parent: 'e' },
    { id: 'e', name: '순환2', keywords: [], parent: 'd' }
  ])
  const by = Object.fromEntries(out.map((t) => [t.id, t.parent]))
  assert.equal(by.b, 'a')
  assert.equal(by.c, undefined)
  assert.ok(by.d === undefined || by.e === undefined)
})

test('AI 로 다시 뽑아도 같은 이름 주제 id·하위 주제·「기타」 고정은 남는다', () => {
  const prev = {
    topics: [
      { id: 'pay', name: '결제', keywords: [] },
      { id: 'prod', name: '상품', keywords: [], parent: 'pay' },
      { id: 'old', name: '없어질 주제', keywords: [] }
    ],
    assign: { w1: 'prod', w2: '_', w3: 'old' }
  }
  const fresh = [
    { id: 'payx', name: '결제', keywords: ['결제'] },
    { id: 'settle', name: '정산', keywords: [] }
  ]
  const out = mergeSuggested(prev, fresh, { w3: 'settle', w4: 'payx' })
  assert.deepEqual(out.topics.map((t) => t.id), ['pay', 'settle', 'prod'])
  assert.equal(out.assign.w1, 'prod')
  assert.equal(out.assign.w2, '_')
  assert.equal(out.assign.w3, 'settle')
  assert.equal(out.assign.w4, 'pay')
})

test('주제 id 「_」(기타 예약)는 받지 않는다', () => {
  const out = cleanTopics([{ id: '_', name: '기타2', keywords: [] }])
  assert.notEqual(out[0].id, '_')
})

test('실패 문구: 한국어 원문은 첫 줄, 영어·명령 경로는 고정 문구', () => {
  assert.equal(userMessage('워크트리를 찾지 못했습니다\n자세히'), '워크트리를 찾지 못했습니다')
  assert.equal(userMessage('Command failed: /usr/local/bin/orca worktree set'), 'Orca 명령이 실패했습니다')
})

test('붙인 사진은 임시 폴더에 저장하고 경로를 돌려준다', async () => {
  const worker = await mountWorker(main, { host: mockHost({}) })
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  const r = (await worker.request('pod.saveImage', { type: 'image/png', data: png.toString('base64') })) as { path: string }
  assert.equal(r.path.startsWith(ATTACH_DIR), true)
  assert.equal(r.path.endsWith('.png'), true)
  assert.equal(Buffer.compare(await readFile(r.path), png), 0)
  await unlink(r.path)
  await worker.deactivate()
})

test('사진이 아닌 파일은 저장하지 않는다', async () => {
  const worker = await mountWorker(main, { host: mockHost({}) })
  let failed = false
  try {
    await worker.request('pod.saveImage', { type: 'text/html', data: Buffer.from('<b>x</b>').toString('base64') })
  } catch {
    failed = true
  }
  assert.equal(failed, true)
  await worker.deactivate()
})

test('터미널 핸들이 없으면 탭으로 이동하지 않는다', async () => {
  const worker = await mountWorker(main, { host: mockHost({}) })
  let failed = false
  try {
    await worker.request('pod.focusTerminal', {})
  } catch {
    failed = true
  }
  assert.equal(failed, true)
  await worker.deactivate()
})

test('관제는 Claude 가 최근에 돈 저장소에, 그 저장소 메인 워크트리에서 Claude 가 돈 적이 있으면 거기서 띄운다', () => {
  const w = (id: string, repoId: string, isMain: boolean, at: number) =>
    ({ id, repoId, isMain, agents: at ? [{ type: 'claude', updatedAt: at }] : [] }) as any
  const snap = (ws: any[]) => ({ workspaces: Object.fromEntries(ws.map((x) => [x.id, x])) }) as any
  assert.equal(pickControlHome(snap([w('a', 'r1', true, 0), w('b', 'r2', false, 50), w('c', 'r2', true, 10)])), 'c')
  assert.equal(pickControlHome(snap([w('a', 'r1', true, 0), w('b', 'r2', false, 50)])), 'b')
  assert.equal(pickControlHome(snap([w('a', 'r1', true, 0)])), null)
})

test('날짜 기록 조회와 잘못된 적립 입력은 모델·작업 세션을 실행하지 않는다',async()=>{
  const host=mockHost({}),worker=await mountWorker(main,{host})
  const view=await worker.request('pod.progress.view',{timezone:'Asia/Seoul'}) as any
  assert.equal(view.count,0);assert.equal('totalXp' in view,false);assert.equal(view.beforeCollection,true)
  let failed=false
  try{await worker.request('pod.progress.change',{id:'missing',xp:1000,kind:'completion'})}catch{failed=true}
  assert.equal(failed,true)
  assert.equal(host.calls.some(call=>/agent.launch|terminal.send|workspace.open/.test(call.method)),false)
  await worker.deactivate()
})

test('중요도 조회와 잘못된 P0/P1/P2 입력은 작업 실행이나 상태 변경을 하지 않는다',async()=>{
  const host=mockHost({}),worker=await mountWorker(main,{host})
  assert.deepEqual(await worker.request('pod.priority.view',{}),{})
  let failed=false
  try{await worker.request('pod.priority.set',{id:'w',level:'P9'})}catch{failed=true}
  assert.equal(failed,true)
  assert.equal(host.calls.some(call=>/agent.launch|terminal.send|workspace.open/.test(call.method)),false)
  await worker.deactivate()
})

test('잘못된 월별·컴퓨터 조회는 외부 도구와 작업을 실행하기 전에 거부한다',async()=>{
 const worker=await mountWorker(main,{host:mockHost({})})
 for(const [name,input] of [['pod.dashboard.month',{month:'2026-13'}],['pod.dashboard.month',{month:'2026-11',shell:'bad'}],['pod.dashboard.machine',{path:'/private'}]] as const){let failed=false;try{await worker.request(name,input)}catch{failed=true}assert.equal(failed,true)}
 await worker.deactivate()
})
