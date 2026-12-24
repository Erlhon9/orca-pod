import { assert, test } from 'orca/testing'
import { InboxRepository, INBOX_KEY } from './inbox'
import type { Snapshot } from './model'

const BASE=Date.UTC(2026,11,15,1)
function snap():Snapshot{return {at:BASE,repos:[],statuses:['in-progress'],workspaces:{w:{id:'w',workspaceId:null,name:'Work',branch:'work',repoId:'r',repo:'Repo',path:'/work',status:'in-progress',parentId:null,childIds:[],isMain:false,pinned:false,unread:false,activity:'working',lastActivityAt:BASE,liveTerminals:1,terminals:[],topic:null,pr:{number:1,state:'open',title:'Change',url:'https://example.test/pr/1',checks:'pending'},comment:'',agents:[{key:'a',type:'codex',state:'working',title:'Agent',prompt:'',lastMessage:'Working',tool:null,since:BASE,updatedAt:BASE,subagents:0,surface:'chat',terminal:null,interrupted:false}]}}}}
function storage(){const data=new Map<string,unknown>();let fail=false;return {data,fail:(next:boolean)=>fail=next,get:async(key:string)=>structuredClone(data.get(key)),set:async(key:string,value:unknown)=>{if(fail)throw new Error('store unavailable');data.set(key,structuredClone(value))}}}

test('첫 스냅샷은 기준선이며 과거 항목을 알림으로 만들지 않는다',async()=>{const store=storage(),repo=new InboxRepository(store),source=snap();assert.equal(await repo.observe(source),false);assert.equal((await repo.view()).items.length,0);assert.ok(store.data.has(INBOX_KEY))})
test('새 답변, 명시 PR 변화와 완료 상태만 정확한 주소에 기록한다',async()=>{const repo=new InboxRepository(storage()),source=snap();await repo.observe(source)
 source.at++;source.workspaces.w.agents[0].lastMessage='Result';await repo.observe(source)
 source.at++;source.workspaces.w.agents[0].state='waiting';await repo.observe(source)
 source.at++;source.workspaces.w.agents[0].state='working';await repo.observe(source)
 source.at++;source.workspaces.w.agents[0].state='done';await repo.observe(source)
 source.at++;source.workspaces.w.pr!.checks='success';await repo.observe(source)
 source.at++;source.workspaces.w.pr!.state='merged';await repo.observe(source)
 source.at++;source.workspaces.w.status='completed';await repo.observe(source)
 const items=(await repo.view()).items;assert.deepEqual(new Set(items.map(i=>i.kind)),new Set(['reply','pr-checks','pr-merged','workspace-completed']))
 assert.equal(items.filter(i=>i.kind==='pr-checks').length,1)
 for(const item of items){assert.equal(item.workspaceId,'w');if(item.kind==='reply')assert.equal(item.sessionKey,'a')}
 assert.equal(items.some(i=>i.title.includes('배포')),false)
})
test('스트리밍 조각 다섯 번은 idle에서 새 답변 한 건으로 확정하고, 새 turn의 같은 답변은 다시 한 건 기록한다',async()=>{const repo=new InboxRepository(storage()),source=snap();await repo.observe(source)
 for(let i=1;i<=5;i++){source.at++;source.workspaces.w.agents[0].lastMessage='stream '+i;await repo.observe(source)}
 source.at++;source.workspaces.w.agents[0].state='idle';await repo.observe(source)
 let view=await repo.view();assert.equal(view.items.filter(i=>i.kind==='reply').length,1);assert.equal(view.items[0].body,'stream 5')
 source.at++;source.workspaces.w.agents[0]={...source.workspaces.w.agents[0],state:'working',since:source.at,prompt:'second turn',lastMessage:''};await repo.observe(source)
 source.at++;source.workspaces.w.agents[0].lastMessage='stream 5';await repo.observe(source)
 source.at++;source.workspaces.w.agents[0].state='done';await repo.observe(source)
 view=await repo.view();assert.equal(view.items.filter(i=>i.kind==='reply').length,2);assert.equal(view.items.filter(i=>i.kind==='session-ended').length,0)
})
test('답변 없는 같은 turn 상태 변화는 한 번만 기록하며 커서는 재시작 뒤에도 그대로다',async()=>{const store=storage(),repo=new InboxRepository(store),source=snap();await repo.observe(source);source.at++;source.workspaces.w.agents[0].lastMessage='';source.workspaces.w.agents[0].state='waiting';await repo.observe(source)
 let view=await repo.view();assert.equal(view.items.filter(i=>i.kind==='waiting').length,1);const id=view.items[0].id;await repo.change({id,read:true})
 source.at++;await new InboxRepository(store).observe(source);view=await new InboxRepository(store).view();assert.equal(view.items.filter(i=>i.kind==='waiting').length,1);assert.equal(view.items[0].read,true)
})
test('기준선의 작업 중 세션도 답변 없이 종료되면 종료 알림을 남긴다',async()=>{const repo=new InboxRepository(storage()),source=snap();source.workspaces.w.agents[0].lastMessage='';await repo.observe(source);source.at++;source.workspaces.w.agents[0].state='done';await repo.observe(source);assert.equal((await repo.view()).items.filter(i=>i.kind==='session-ended').length,1)})
test('같은 source는 재등장해도 중복하지 않고 읽음 상태는 재시작 뒤에도 남는다',async()=>{const store=storage(),source=snap(),repo=new InboxRepository(store);await repo.observe(source);source.at++;source.workspaces.w.agents[0].state='idle';source.workspaces.w.agents[0].lastMessage='Same';await repo.observe(source);source.at++;source.workspaces.w.agents[0].lastMessage='Other';await repo.observe(source);source.at++;source.workspaces.w.agents[0].lastMessage='Same';await repo.observe(source);let view=await repo.view();assert.equal(view.items.filter(i=>i.kind==='reply').length,2);await repo.change({id:view.items.find(i=>i.body==='Same')!.id,read:true});view=await new InboxRepository(store).view();assert.equal(view.unread,1);assert.equal(view.items.find(i=>i.body==='Same')!.read,true)})
test('명시 record는 중복되지 않고 유효하지 않은 입력과 저장 실패가 기존 상태를 덮어쓰지 않는다',async()=>{const store=storage(),repo=new InboxRepository(store),input={id:'reminder-1',kind:'reminder',title:'예약 도착',body:'check',workspaceId:'w',sessionKey:'a',at:BASE};assert.equal(await repo.record(input),true);assert.equal(await repo.record(input),false);await assert.rejects(()=>repo.record({id:'x'}));store.fail(true);await assert.rejects(()=>repo.record({...input,id:'reminder-2'}));store.fail(false);assert.equal(await repo.record({...input,id:'reminder-2'}),true);assert.equal((await repo.view()).items.length,2)})
test('항목은 최근 200개만 남기며 최초 기준선 이후에만 쌓인다',async()=>{const repo=new InboxRepository(storage()),source=snap();await repo.observe(source);source.workspaces.w.agents[0].state='idle';for(let i=0;i<205;i++){source.at++;source.workspaces.w.agents[0].lastMessage='reply '+i;await repo.observe(source)}const view=await repo.view();assert.equal(view.items.length,200);assert.equal(view.items.some(i=>i.body==='reply 0'),false);assert.equal(view.items.some(i=>i.body==='reply 204'),true)})
test('같은 PR도 success에서 pending을 거쳐 다시 success가 되면 검사 통과를 다시 기록한다',async()=>{const repo=new InboxRepository(storage()),source=snap();await repo.observe(source);source.at++;source.workspaces.w.pr!.checks='success';await repo.observe(source);source.at++;source.workspaces.w.pr!.checks='pending';await repo.observe(source);source.at++;source.workspaces.w.pr!.checks='success';await repo.observe(source);assert.equal((await repo.view()).items.filter(i=>i.kind==='pr-checks').length,2)})
test('이미 병합된 PR의 검사 변화는 병합 알림을 반복하지 않는다',async()=>{const repo=new InboxRepository(storage()),source=snap();await repo.observe(source);source.at++;source.workspaces.w.pr!.state='merged';await repo.observe(source);source.at++;source.workspaces.w.pr!.checks='success';await repo.observe(source);const items=(await repo.view()).items;assert.equal(items.filter(i=>i.kind==='pr-merged').length,1);assert.equal(items.filter(i=>i.kind==='pr-checks').length,1)})
test('같은 업무에 다른 병합 PR이 연결되면 새 PR의 상태도 기록한다',async()=>{const repo=new InboxRepository(storage()),source=snap();source.workspaces.w.pr!.state='merged';await repo.observe(source);source.at++;source.workspaces.w.pr!.number=2;await repo.observe(source);assert.equal((await repo.view()).items.filter(i=>i.kind==='pr-merged').length,1)})
test('완료에서 진행으로 돌아왔다가 다시 완료되면 완료 상태 변화를 다시 기록한다',async()=>{const repo=new InboxRepository(storage()),source=snap();await repo.observe(source);source.at++;source.workspaces.w.status='completed';await repo.observe(source);source.at++;source.workspaces.w.status='in-progress';await repo.observe(source);source.at++;source.workspaces.w.status='completed';await repo.observe(source);assert.equal((await repo.view()).items.filter(i=>i.kind==='workspace-completed').length,2)})

test('전체 읽음은 지정한 항목만 한 번에 저장하고 실패하면 모두 안 읽음으로 유지한다',async()=>{
 const store=storage(),repo=new InboxRepository(store)
 const record=(id:string)=>repo.record({id,kind:'reply',title:'Reply',body:'Result',workspaceId:'w',sessionKey:'a',at:BASE})
 await record('a');await record('b');await record('new')
 store.fail(true);await assert.rejects(()=>repo.change({ids:['a','b'],read:true}));assert.equal((await repo.view()).unread,3)
 store.fail(false);await repo.change({ids:['a','b','removed'],read:true})
 const result=await new InboxRepository(store).view();assert.equal(result.unread,1);assert.equal(result.items.find(i=>i.id==='new')?.read,false)
 await assert.rejects(()=>repo.change({ids:['a'],read:false} as any))
 await assert.rejects(()=>repo.change({ids:'all',read:true} as any))
})
