// 워커의 입력 검증: 빈 값이나 엉뚱한 값은 CLI 를 부르기 전에 거절한다.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { readFile, unlink } from 'node:fs/promises'
import { ATTACH_DIR, cleanTopics, mergeSuggested, pickControlHome, userMessage } from './worker'
import { WATCH_KEY, emptyWatch } from './control-watch'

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
