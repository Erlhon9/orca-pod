import { assert, test } from 'orca/testing'
import { AttentionRepository, ATTENTION_KEY } from './attention'
import { decisionSourceVersion } from './decision-proposal'
import { replyToDecision } from './decision-reply'
import { relayTool } from './relay'
import type { Snapshot } from './model'

function setup(){
  const agent={key:'s',type:'claude',state:'idle',title:'Review',prompt:'Prepare options',lastMessage:'The small change is ready. Shall we use this approach?',tool:null,since:1,updatedAt:2,subagents:0,surface:'chat',terminal:null,orcaSessionId:'00000000-0000-0000-0000-000000000001',interrupted:false}
  const work={id:'w',workspaceId:null,name:'Work',repoId:'r',repo:'Repo',path:'',branch:'main',status:'in-progress',parentId:null,childIds:[],isMain:false,pinned:false,unread:false,activity:'active',lastActivityAt:1,liveTerminals:0,terminals:[],topic:null,pr:null,comment:'',agents:[agent]}
  const snap={at:2,repos:[],workspaces:{w:work},statuses:[]} as unknown as Snapshot
  const data=new Map<string,unknown>();let fail=false
  const storage={get:async(key:string)=>structuredClone(data.get(key)),set:async(key:string,value:unknown)=>{if(fail)throw new Error('store failed');data.set(key,structuredClone(value))}}
  const attention=new AttentionRepository(storage)
  const input=()=>({key:'s',sourceVersion:decisionSourceVersion(snap.workspaces.w,snap.workspaces.w.agents[0]),title:'Choose implementation',summary:'Which approach should the agent take?',evidence:'Shall we use this approach?',options:[{label:'Small change',text:'Proceed with the small change only.'},{label:'Revise',text:'Revise the proposal before proceeding.'}],recommended:0,reason:'The current reply says the small change is ready.'})
  return {snap,agent,data,storage,attention,input,fail:()=>{fail=true}}
}
test('자연어 답변은 자동 결재가 아니며 근거가 있는 구조화 요청만 영속 카드가 된다',async()=>{
  const f=setup();assert.equal((await f.attention.view(f.snap)).current,null)
  const v=await f.attention.propose(f.input(),f.snap),id=v.current!.id
  assert.equal(v.current!.kind,'decision');assert.equal(v.current!.decision!.recommended,0)
  assert.equal((await f.attention.propose(f.input(),f.snap)).items.length,1)
  await assert.rejects(()=>f.attention.propose({...f.input(),evidence:'This sentence never appeared here.'},f.snap))
  await assert.rejects(()=>f.attention.propose({...f.input(),options:[{label:'Other',text:'A different instruction'}],recommended:0},f.snap))
  assert.equal((await new AttentionRepository(f.storage).view(f.snap)).current!.id,id)
  assert.deepEqual(JSON.parse(JSON.stringify(v)),v)
})
test('짧은 한국어 판단 요청도 근거가 되며 관측 시각만 바뀌면 결재안을 유지한다',async()=>{
  const f=setup();f.agent.lastMessage='진행할까요?'
  const v=await f.attention.propose({...f.input(),evidence:'진행할까요?'},f.snap)
  f.agent.updatedAt=99;f.snap.at=100
  assert.equal((await f.attention.view(f.snap)).current!.id,v.current!.id)
})
test('원문 변경·실행 재개·네이티브 질문은 오래된 결재안을 무효화하고 다른 세션으로 바꾸지 않는다',async()=>{
  for(const update of [{lastMessage:'A new reply supersedes the request.'},{state:'working'},{state:'blocked'},{state:'waiting',tool:{name:'AskUserQuestion',input:'{}'}}]){
    const f=setup(),input=f.input();await f.attention.propose(input,f.snap);Object.assign(f.agent,update)
    const view=await f.attention.view(f.snap);assert.equal(view.items.some(item=>item.kind==='decision'),false)
    await assert.rejects(()=>f.attention.propose(input,f.snap))
  }
  const f=setup();await assert.rejects(()=>f.attention.propose({...f.input(),key:'unknown'},f.snap))
})
test('결재 준비는 읽기 전용 관제와 선택 범위 밖에서 거부한다',async()=>{
  const f=setup();let calls=0
  const deps={snapshot:async()=>f.snap,cli:async()=>null,proposeDecision:async()=>{calls++;return {ok:true}}}
  await assert.rejects(()=>relayTool({...deps,readOnly:true},'pod_attention_propose',f.input()))
  await assert.rejects(()=>relayTool({...deps,historyWorkspaceIds:['other']},'pod_attention_propose',f.input()))
  assert.equal(calls,0);await relayTool(deps,'pod_attention_propose',f.input());assert.equal(calls,1)
})
test('서명은 저장된 선택지의 정확한 문장을 보내고 접수 뒤 다음 카드로 넘기며 선택을 보존한다',async()=>{
  const f=setup(),view=await f.attention.propose(f.input(),f.snap),sent:string[][]=[]
  const deps={attention:f.attention,snapshot:async()=>f.snap,cli:async(args:string[])=>{sent.push(args);return {status:'accepted'}},post:()=>{}}
  const result=await replyToDecision(deps,{id:view.current!.id,option:1})
  assert.equal(result.status,'accepted');assert.equal(result.view.current,null)
  assert.equal(result.view.recent[0].signedOption,1);assert.equal(result.view.recent[0].deliveryStatus,'accepted')
  assert.ok(sent[0].includes('--id'));assert.ok(sent[0].includes('orca_session_id:00000000-0000-0000-0000-000000000001'))
  assert.ok(sent[0].includes('--text=Revise the proposal before proceeding.'))
  await assert.rejects(()=>replyToDecision(deps,{id:view.current!.id,option:1}));assert.equal(sent.length,1)
})
test('두 번 서명해도 영속 전달 예약은 한 번만 성공한다',async()=>{
  const f=setup(),v=await f.attention.propose(f.input(),f.snap);let sent=0
  const deps={attention:f.attention,snapshot:async()=>f.snap,cli:async()=>{sent++;return {status:'accepted'}},post:()=>{}}
  const results=await Promise.allSettled([replyToDecision(deps,{id:v.current!.id,option:0}),replyToDecision(deps,{id:v.current!.id,option:0})])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(sent,1)
})
test('서명 직전 원문 변경과 저장 실패는 메시지를 보내지 않는다',async()=>{
  for(const fail of ['source','storage']){
    const f=setup(),v=await f.attention.propose(f.input(),f.snap);let reads=0,sent=0
    if(fail==='storage')f.fail()
    await assert.rejects(()=>replyToDecision({attention:f.attention,snapshot:async()=>{if(++reads===2&&fail==='source')f.agent.lastMessage='The source changed';return f.snap},cli:async()=>{sent++;return {status:'accepted'}},post:()=>{}},{id:v.current!.id,option:0}))
    assert.equal(sent,0)
  }
})
test('전달 실패·불명확 영수증은 카드를 남기고 재시작 뒤에도 중복 전송을 막는다',async()=>{
  for(const throws of [true,false]){
    const f=setup(),v=await f.attention.propose(f.input(),f.snap);let sent=0
    const deps={attention:f.attention,snapshot:async()=>f.snap,cli:async()=>{sent++;if(throws)throw new Error('transport lost');return {}},post:()=>{}}
    try{await replyToDecision(deps,{id:v.current!.id,option:0})}catch{}
    const attention=new AttentionRepository(f.storage),current=await attention.view(f.snap)
    assert.equal(current.current!.deliveryStatus,'uncertain');assert.equal(current.current!.signedOption,0)
    await assert.rejects(()=>replyToDecision({...deps,attention},{id:v.current!.id,option:0}));assert.equal(sent,1)
  }
})
test('네이티브 승인·질문과 잘못된 선택지는 서명 API로 전달하지 않는다',async()=>{
  const f=setup();f.agent.state='blocked';const v=await f.attention.view(f.snap);let sent=0
  await assert.rejects(()=>replyToDecision({attention:f.attention,snapshot:async()=>f.snap,cli:async()=>{sent++;return {}},post:()=>{}},{id:v.current!.id,option:0}));assert.equal(sent,0)
  const root=f.data.get(ATTENTION_KEY) as any;root.items[v.current!.id].kind='decision';root.items[v.current!.id].decision={sourceVersion:'fake',options:[]};f.data.set(ATTENTION_KEY,root)
  await assert.rejects(()=>new AttentionRepository(f.storage).view(f.snap))
})
