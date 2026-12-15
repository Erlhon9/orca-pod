import {assert,test} from 'orca/testing'
import {SessionMessages,SESSION_MESSAGES_KEY} from './session-message'
import type {Snapshot} from './model'
function setup(){
 const a={key:'s',type:'claude',state:'idle',surface:'chat',orcaSessionId:'00000000-0000-0000-0000-000000000001',terminal:null,tool:null}
 const w={id:'w',status:'in-progress',agents:[a]};const data=new Map<string,unknown>();let fail=false,sends:string[][]=[]
 const storage={get:async(k:string)=>structuredClone(data.get(k)),set:async(k:string,v:unknown)=>{if(fail)throw new Error('store failed');data.set(k,structuredClone(v))}}
 const repo=new SessionMessages(storage),input={id:'request-1',workspaceId:'w',sessionKey:'s',text:'새 기획을 같이 만들어보자. 선택지 대신 화면 흐름을 검토해줘.'}
 const deps={snapshot:async()=>({workspaces:{w}} as unknown as Snapshot),cli:async(args:string[])=>{sends.push(args);return {status:'accepted'}}}
 return {a,w,data,storage,repo,input,deps,sends,fail:()=>{fail=true}}
}
test('질문 없는 열린 세션의 자유 입력을 그대로 한 번만 보내고 접수로 기록한다',async()=>{
 const f=setup(),results=await Promise.all([f.repo.send(f.input,f.deps),f.repo.send(f.input,f.deps)])
 assert.equal(results[0].status,'accepted');assert.equal(f.sends.length,1);assert.ok(f.sends[0].includes('--text='+f.input.text))
 assert.equal((await new SessionMessages(f.storage).send(f.input,f.deps)).status,'accepted');assert.equal(f.sends.length,1)
 await assert.rejects(()=>f.repo.send({...f.input,text:'바뀐 메시지'},f.deps))
})
test('세션 응답 종료는 열린 채팅 업무의 재개를 막지 않지만 완료 업무·잘못된 대상·네이티브 질문은 거부한다',async()=>{
 const ended=setup();ended.a.state='done';assert.equal((await ended.repo.send(ended.input,ended.deps)).status,'accepted')
 for(const mode of ['completed','wrong','blocked','question','closed-terminal']){
  const f=setup();if(mode==='completed')f.w.status='completed';if(mode==='wrong')f.input.workspaceId='other';if(mode==='blocked')f.a.state='blocked';if(mode==='question')f.a.tool={name:'AskUserQuestion'} as any;if(mode==='closed-terminal'){f.a.state='done';f.a.surface='terminal'}
  await assert.rejects(()=>f.repo.send(f.input,f.deps));assert.equal(f.sends.length,0)
 }
})
test('저장 실패는 전송하지 않고 불확실한 전달은 재시작 후에도 재시도하지 않는다',async()=>{
 const f=setup();f.fail();await assert.rejects(()=>f.repo.send(f.input,f.deps));assert.equal(f.sends.length,0)
 const g=setup();g.deps.cli=async(args)=>{g.sends.push(args);throw new Error('connection lost')}
 assert.equal((await g.repo.send(g.input,g.deps)).status,'uncertain')
 assert.equal((await new SessionMessages(g.storage).send(g.input,g.deps)).status,'uncertain');assert.equal(g.sends.length,1)
 const root=g.data.get(SESSION_MESSAGES_KEY) as any[];root[0].status='sending';g.data.set(SESSION_MESSAGES_KEY,root)
 assert.equal((await new SessionMessages(g.storage).send(g.input,g.deps)).status,'uncertain');assert.equal(g.sends.length,1)
})
