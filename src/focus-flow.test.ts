import assert from 'node:assert/strict'
import {test} from 'node:test'
import {flowEntries,flowObservation,flowWorks,workTags,sessionRequest} from './focus-flow'
import type {WorkspaceView} from './model'

const work=(extra:Partial<WorkspaceView>={}):WorkspaceView=>({id:'work',name:'Example',status:'in-progress',lastActivityAt:1,agents:[],pr:null,...extra} as WorkspaceView)
test('자동 에이전트 메일은 사용자 요청으로 표시하지 않고 일반 요청은 그대로 보존한다',()=>{
  assert.equal(sessionRequest('──── From: Worker (worker_done) ────\nSubject: Done\n[Agent mail. Status never wakes]'),'')
  assert.equal(sessionRequest('──── From: Worker (worker_done) ──── Subject: Done. Truncated host preview…'),'')
  assert.equal(sessionRequest('From: 고객 요청 내용을 정리해줘'),'From: 고객 요청 내용을 정리해줘')
})
test('집중 흐름은 실행 관측과 사용자가 정한 진행 상태를 구분한다',()=>{
  assert.deepEqual(flowObservation(work(),[],[]),{stage:'working',kind:'progress-status',live:false})
  const active=work({status:'completed',agents:[{state:'working'}] as WorkspaceView['agents']})
  assert.deepEqual(flowObservation(active,[],[]),{stage:'working',kind:'working',live:true})
  assert.deepEqual(flowObservation(active,[{workspaceId:'work',kind:'approval'}],[]),{stage:'decision',kind:'approval',live:true})
})
test('집중 흐름은 검사 통과와 머지 및 전달 접수를 완료 상태로 올리지 않는다',()=>{
  const pr={number:1,state:'open',checks:'success',title:'Example',url:'https://example.invalid'}
  assert.deepEqual(flowObservation(work({pr}),[],[]),{stage:'review',kind:'checks-passed',live:true})
  assert.deepEqual(flowObservation(work({pr:{...pr,state:'merged'}}),[],[]),{stage:'result',kind:'merged',live:true})
  assert.deepEqual(flowObservation(work(),[],[{workspaceId:'work',deliveryStatus:'accepted'}]),{stage:'waiting',kind:'accepted',live:true})
  assert.deepEqual(flowObservation(work(),[],[{workspaceId:'work',deliveryStatus:'response-observed'}]),{stage:'result',kind:'response-observed',live:true})
  assert.deepEqual(flowObservation(work({status:'completed'}),[],[]),{stage:'result',kind:'completed-status',live:false})
})
test('대기 질문이 없어도 모든 전달된 작업을 보존하고 판단과 실제 작업을 먼저 보여준다',()=>{
  const idle=work({id:'idle',status:'on-hold'}),review=work({id:'review',status:'in-review'}),active=work({id:'active',agents:[{state:'working'}] as WorkspaceView['agents']})
  assert.deepEqual(flowWorks([idle,review,active],[],[]).map(w=>w.id),['active','review','idle'])
  assert.deepEqual(flowWorks([idle,review,active],[{workspaceId:'idle',kind:'question'}],[]).map(w=>w.id),['idle','active','review'])
})
test('이전 전달 접수나 응답 관측은 현재 PR 검사 실패와 검토 상태를 가리지 않는다',()=>{
  const pr={number:1,state:'open',checks:'failure',title:'Example',url:'https://example.invalid'}
  for(const deliveryStatus of ['accepted','response-observed']){
    const recent=[{workspaceId:'work',deliveryStatus}]
    assert.deepEqual(flowObservation(work({pr}),[],recent),{stage:'review',kind:'checks-failed',live:true})
    assert.deepEqual(flowObservation(work({pr:{...pr,checks:'pending'}}),[],recent),{stage:'review',kind:'checks-pending',live:true})
    assert.deepEqual(flowObservation(work({status:'in-review'}),[],recent),{stage:'review',kind:'review-status',live:false})
  }
})
test('활동 시각만 갱신돼도 같은 단계의 작업 행은 자리를 바꾸지 않고 판단 큐의 순서를 따른다',()=>{
  const a=work({id:'a',name:'Alpha',lastActivityAt:1}),b=work({id:'b',name:'Beta',lastActivityAt:100})
  assert.deepEqual(flowWorks([b,a],[],[]).map(w=>w.id),['a','b'])
  assert.deepEqual(flowWorks([{...b,lastActivityAt:3000},{...a,lastActivityAt:2000}],[],[]).map(w=>w.id),['a','b'])
  assert.deepEqual(flowWorks([a,b],[{workspaceId:'b',kind:'question'},{workspaceId:'a',kind:'question'}],[]).map(w=>w.id),['b','a'])
})

test('같은 작업의 세션을 빠짐없이 보존하고 질문과 실행 상태를 다른 세션에 옮기지 않는다',()=>{
  const w=work({agents:[{key:'a',title:'A',state:'waiting'},{key:'b',title:'B',state:'working'},{key:'c',title:'C',state:'done'}] as WorkspaceView['agents']})
  const rows=flowEntries([w],[{workspaceId:'work',sessionKey:'a',kind:'question'}],[])
  assert.deepEqual(rows.map(row=>[row.agent?.key,row.observation.kind]),[['a','question'],['b','working'],['c','session-ended']])
  const noQuestion=flowEntries([w],[],[{workspaceId:'work',sessionKey:'a',deliveryStatus:'accepted'}])
  assert.equal(noQuestion.find(row=>row.agent?.key==='c')?.observation.kind,'session-ended')
  assert.equal(noQuestion.find(row=>row.agent?.key==='a')?.observation.kind,'accepted')
})

test('세션 없는 작업도 남기고 네 행을 넘는 세션 목록을 자르지 않는다',()=>{
  const agents=Array.from({length:12},(_,i)=>({key:`session-${i}`,title:`Session ${i}`,state:'idle'})) as WorkspaceView['agents']
  const rows=flowEntries([work({agents}),work({id:'empty',agents:[]})],[],[])
  assert.equal(rows.length,13);assert.equal(new Set(rows.filter(row=>row.agent).map(row=>row.agent!.key)).size,12)
  assert.equal(rows.find(row=>row.work.id==='empty')?.agent,null)
})

test('작업 전체의 판단과 전달 기록은 세션마다 복제하지 않고 작업 행 하나로 표시한다',()=>{
  const w=work({agents:[{key:'a',title:'A',state:'idle'},{key:'b',title:'B',state:'idle'}] as WorkspaceView['agents']})
  const rows=flowEntries([w],[{workspaceId:'work',sessionKey:null,kind:'checks'}],[])
  assert.equal(rows.length,3);assert.equal(rows.filter(row=>row.observation.stage==='decision').length,1)
  assert.equal(rows[0].agent,null)
  assert.ok(rows.filter(row=>row.agent).every(row=>row.observation.kind==='session-idle'))
  const sent=flowEntries([w],[],[{workspaceId:'work',sessionKey:null,deliveryStatus:'accepted'}])
  assert.equal(sent.filter(row=>row.observation.kind==='accepted').length,1)
  assert.equal(sent.find(row=>row.observation.kind==='accepted')?.agent,null)
})

test('응답 종료·읽지 않음·PR 머지는 업무 완료나 내 확인으로 승격하지 않는다',()=>{
  const w=work({unread:true,agents:[{key:'a',title:'A',state:'done'}] as WorkspaceView['agents'],pr:{number:1,state:'merged',checks:'success',title:'PR',url:'https://example.invalid'}} as Partial<WorkspaceView>)
  assert.equal(flowEntries([w],[],[])[0].group,'open')
  assert.equal(flowEntries([{...w,status:'completed'}],[],[])[0].group,'completed')
  assert.equal(flowEntries([{...w,status:'completed'}],[{workspaceId:w.id,sessionKey:'a',kind:'question'}],[])[0].group,'mine')
  assert.equal(flowEntries([{...w,status:'completed',agents:[{...w.agents[0],state:'working'}]}],[],[])[0].group,'running')
})
test('대괄호 표시는 그대로 추출하고 날짜·중요도 의미를 자동 추론하지 않는다',()=>{
  assert.deepEqual(workTags('[저녁에진행] [배포후답변준비] Work','[저녁에진행] Session'),['저녁에진행','배포후답변준비'])
  assert.deepEqual(workTags('Work [not a prefix]'),[])
})
