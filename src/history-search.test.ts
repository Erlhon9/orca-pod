import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {historySearchInput,searchHistory} from './history-search'
import {relayTool} from './relay'
import type {Snapshot} from './model'

const snapshot={workspaces:{w:{id:'w',path:'/fictional/current'},other:{id:'other',path:'/fictional/other'}}} as unknown as Snapshot
const hit=(props:Record<string,unknown>={})=>({title:'Decision',agent:'codex',sessionId:'provider-id',cwd:'/fictional/current',updatedAt:'2026-12-01T00:00:00Z',source:{presence:'present',filePath:'/private/transcript'},evidence:{role:'assistant',snippet:'We chose a small change.',timestamp:123},resumeCommand:'never run this',...props})
const results=(hits:unknown[])=>({kind:'results',hits,page:{hasMore:false,cursor:null},truncated:{candidates:false,snippets:0,query:false,freshness:false}})
const setup=(response:unknown=results([hit()]),index:unknown={enabled:true,phase:'current'})=>{
  const calls:string[][]=[]
  return {calls,cli:async(args:string[])=>{calls.push(args);return {result:args.includes('--index-status')?index:response}}}
}

test('선택한 실제 작업 경로에서 검색하고 실행 명령·파일 위치·provider 주소는 결과로 내보내지 않는다',async()=>{
  const deps=setup(),query='--flag; $(echo test)'
  const value=await searchHistory({...deps,workspaceIds:['w']},snapshot,historySearchInput({query}))
  assert.equal(value.available,true)
  assert.deepEqual(deps.calls[1],['search','--query='+query,'--scope','conversation','--limit','8','--sort','relevance','--path=/fictional/current'])
  assert.equal((value as any).matches[0].evidence.text,'We chose a small change.')
  assert.equal(JSON.stringify(value).includes('/private'),false)
  assert.equal(JSON.stringify(value).includes('provider-id'),false)
  assert.equal(JSON.stringify(value).includes('never run'),false)
})

test('임의 경로·호스트·긴 검색어와 선택 범위 밖 요청은 CLI 호출 전에 거절한다',async()=>{
  for(const input of [{query:'x',path:'/private'},{query:'x',environment:'remote'},{query:' '},{query:'x'.repeat(501)},null,[]])assert.throws(()=>historySearchInput(input))
  const deps=setup()
  await assert.rejects(()=>searchHistory({...deps,workspaceIds:['w']},snapshot,{query:'decision',workspaceId:'other'}))
  await assert.rejects(()=>searchHistory({...deps,workspaceIds:[]},snapshot,{query:'decision'}))
  await assert.rejects(()=>searchHistory(deps,snapshot,{query:'decision',workspaceId:'missing'}))
  assert.equal(deps.calls.length,0)
})

test('검색기의 하위 경로 결과도 선택한 작업 cwd와 다르면 제거하고 부분 결과로 표시한다',async()=>{
  const deps=setup(results([hit(),hit({cwd:'/fictional/current/child'}),hit({cwd:'/fictional/other'}),hit({cwd:42})]))
  const value:any=await searchHistory({...deps,workspaceIds:['w']},snapshot,{query:'decision'})
  assert.equal(value.matches.length,1);assert.equal(value.partial,true)
})

test('검색 비활성·준비 안 됨·오류를 결과 없음으로 바꾸지 않고 검색 설정도 바꾸지 않는다',async()=>{
  for(const index of [{enabled:false,phase:'disabled'},{}]){
    const deps=setup(results([]),index),value=await searchHistory(deps,snapshot,{query:'decision'})
    assert.equal(value.available,false);assert.equal(deps.calls.length,1)
  }
  const deps=setup({kind:'unavailable',reason:'not-ready'})
  assert.equal((await searchHistory(deps,snapshot,{query:'decision'})).available,false)
  const failed=await searchHistory({cli:async()=>{throw new Error('unsupported')}},snapshot,{query:'decision'})
  assert.equal(failed.available,false)
})

test('색인 중·잘린 검색·더 있는 결과·제목만 일치한 결과의 한계를 보존한다',async()=>{
  const result={...results([hit({evidence:null})]),page:{hasMore:true},truncated:{candidates:true,snippets:2,query:false,freshness:false}}
  const deps=setup(result,{enabled:true,phase:'indexing'})
  const value:any=await searchHistory(deps,snapshot,{query:'decision'})
  assert.equal(value.available,true);assert.equal(value.partial,true);assert.equal(value.hasMore,true)
  assert.equal(value.matches[0].evidence,null)
})

test('검색 출력은 8건·근거 1600자 안으로 제한하고 불확실한 원문 상태를 유지한다',async()=>{
  const deps=setup(results(Array.from({length:10},()=>hit({evidence:{snippet:'x'.repeat(5000)},source:{presence:'missing'}}))))
  const value:any=await searchHistory(deps,snapshot,{query:'decision'})
  assert.equal(value.matches.length,8);assert.equal(value.matches[0].evidence.text.length,1600)
  assert.equal(value.matches[0].source,'missing');assert.equal(value.partial,true)
})

test('색인 조회 중 관제가 취소되면 본문 검색을 시작하지 않는다',async()=>{
  let active=true,calls=0
  await assert.rejects(()=>searchHistory({active:()=>active,cli:async()=>{calls++;active=false;return {result:{enabled:true,phase:'current'}}}},snapshot,{query:'decision'}))
  assert.equal(calls,1)
})

test('자동·읽기 전용 브리핑에는 과거 검색을 열지 않으며 일반 요청은 선택 범위를 지킨다',async()=>{
  const deps=setup()
  await assert.rejects(()=>relayTool({...deps,readOnly:true,snapshot:async()=>snapshot},'pod_search_history',{query:'decision'}))
  assert.equal(deps.calls.length,0)
  const value:any=await relayTool({...deps,snapshot:async()=>snapshot,historyWorkspaceIds:['w']},'pod_search_history',{query:'decision'})
  assert.equal(value.available,true);assert.ok(deps.calls[1].includes('--path=/fictional/current'))
})
