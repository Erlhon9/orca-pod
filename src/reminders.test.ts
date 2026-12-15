import assert from 'node:assert/strict'
import {test} from 'node:test'
import {ReminderRepository,REMINDERS_KEY,reminderTime} from './reminders'
import type {Snapshot} from './model'

const snapshot=():Snapshot=>({at:100,repos:[],statuses:[],workspaces:{w:{id:'w',name:'Work',repo:'Repo',status:'in-progress',agents:[{key:'a',title:'Session',state:'idle',lastMessage:'A source excerpt, not an obligation.',updatedAt:100}]}}} as unknown as Snapshot)
function fixture(){
  const data:Record<string,unknown>={};let fail=false,writes=0,ids=0
  const storage={get:async(key:string)=>structuredClone(data[key]),set:async(key:string,value:unknown)=>{if(fail)throw new Error('storage failure');data[key]=structuredClone(value);writes++}}
  return {data,storage,repo:new ReminderRepository(storage,()=>`saved-${++ids}`),fail:(v:boolean)=>{fail=v},writes:()=>writes}
}
test('이어갈 후보는 출처 발췌이며 완료·진행 중·승인·질문 대기는 중복 리마인드하지 않는다',async()=>{
  const f=fixture(),s=snapshot();let v=await f.repo.view(s,{},1000)
  assert.equal(v.items.length,1);assert.equal(v.items[0].kind,'resume');assert.equal(v.items[0].sessionKey,'a');assert.equal(v.items[0].excerpt,s.workspaces.w.agents[0].lastMessage);assert.equal(f.writes(),0)
  for(const status of ['completed','on-hold']){s.workspaces.w.status=status;assert.equal((await f.repo.view(s)).items.length,0)}
  s.workspaces.w.status='in-progress'
  for(const state of ['working','blocked'] as const){s.workspaces.w.agents[0].state=state;assert.equal((await f.repo.view(s)).items.length,0)}
  s.workspaces.w.agents[0].state='waiting';s.workspaces.w.agents[0].tool={name:'AskUserQuestion',input:'{}'}
  assert.equal((await f.repo.view(s)).items.length,0)
})
test('저장한 다음 할 일은 세션을 임의 선택하지 않고 작업 주소로 보여준다',async()=>{
  const f=fixture(),journal={w:{goal:'Review',nextStep:'Compare the results',doneWhen:'',note:'',updatedAt:100,reviewed:null}}
  const v=await f.repo.view(snapshot(),journal,1000)
  assert.equal(v.items[0].kind,'next-step');assert.equal(v.items[0].sessionKey,null);assert.equal(v.items[0].excerpt,'Compare the results')
})
test('봤어요는 같은 근거를 재개 후에도 숨기며 새로운 답변은 다시 보여준다',async()=>{
  const f=fixture(),s=snapshot(),item=(await f.repo.view(s,{},1000)).items[0]
  await f.repo.change({action:'dismiss',id:item.id,fingerprint:item.fingerprint},s,{},1000)
  const reopened=new ReminderRepository(f.storage)
  assert.equal((await reopened.view(s,{},2000)).items.length,0)
  s.workspaces.w.agents[0].updatedAt=3000;assert.equal((await reopened.view(s,{},3000)).items.length,0)
  s.workspaces.w.agents[0].lastMessage='New evidence';assert.equal((await reopened.view(s,{},4000)).items.length,1)
  assert.equal(s.workspaces.w.status,'in-progress')
})
test('미룬 항목은 정해진 시간이 지나면 재시작 후 다시 보이며 과거 작업을 완료하지 않는다',async()=>{
  const f=fixture(),s=snapshot(),item=(await f.repo.view(s,{},1000)).items[0]
  const later=await f.repo.change({action:'later',id:item.id,fingerprint:item.fingerprint,minutes:60},s,{},1000)
  assert.equal(later.items.length,0);assert.equal(later.upcoming[0].dueAt,3_601_000)
  const reopened=new ReminderRepository(f.storage)
  assert.equal((await reopened.view(s,{},3_600_999)).items.length,0)
  assert.equal((await reopened.view(s,{},3_601_000)).items.length,1)
  assert.equal(s.workspaces.w.status,'in-progress')
})
test('명시 저장은 정확한 대상에 중복 없이 남고 지금 보기와 다시 미루기가 예약 시간을 바꾼다',async()=>{
  const f=fixture(),s=snapshot(),input={action:'pin',workspaceId:'w',sessionKey:'a',title:'Review later',minutes:120}
  let v=await f.repo.change(input,s,{},1000);assert.equal(v.items.length,0);assert.equal(v.upcoming.length,1)
  v=await f.repo.change(input,s,{},2000);assert.equal(v.upcoming.length,1);assert.equal(v.upcoming[0].dueAt,7_201_000)
  let item=v.upcoming[0];v=await f.repo.change({action:'later',id:item.id,fingerprint:item.fingerprint,minutes:1},s,{},2000)
  assert.equal(v.upcoming[0].dueAt,62_000)
  item=v.upcoming[0];v=await f.repo.change({action:'restore',id:item.id,fingerprint:item.fingerprint},s,{},3000)
  assert.equal(v.items[0].dueAt,3000);assert.equal(v.upcoming.length,0)
  item=v.items[0];await f.repo.change({action:'dismiss',id:item.id,fingerprint:item.fingerprint},s,{},4000)
  v=await f.repo.change(input,s,{},5000);assert.equal(v.upcoming.length,1);assert.equal((f.data[REMINDERS_KEY] as any).saved.length,1)
})
test('저장 실패와 오래된 근거는 원래 목록을 보존하고 사라진 저장 대상은 다른 세션으로 바꾸지 않는다',async()=>{
  const f=fixture(),s=snapshot(),item=(await f.repo.view(s,{},1000)).items[0]
  f.fail(true);await assert.rejects(()=>f.repo.change({action:'dismiss',id:item.id,fingerprint:item.fingerprint},s,{},1000));assert.equal((await f.repo.view(s)).items.length,1)
  f.fail(false);s.workspaces.w.agents[0].lastMessage='Changed';await assert.rejects(()=>f.repo.change({action:'dismiss',id:item.id,fingerprint:item.fingerprint},s,{},1000),/바뀌었습니다/)
  await f.repo.change({action:'pin',workspaceId:'w',sessionKey:'a',title:'Remember'},s,{},1000)
  s.workspaces.w.agents=[];const v=await f.repo.view(s,{},2000);assert.equal(v.items[0].available,false);assert.equal(v.items[0].sessionKey,'a')
})
test('잘못된 대상·시간·입력·저장 스키마를 거절하고 동시 저장을 직렬화한다',async()=>{
  const f=fixture(),s=snapshot()
  for(const input of [null,[],{action:'pin',workspaceId:'w',sessionKey:'missing',title:'X'},{action:'pin',workspaceId:'w',sessionKey:'a',title:'X',minutes:-1},{action:'pin',workspaceId:'w',sessionKey:'a',title:'X',command:'bad'}])await assert.rejects(()=>f.repo.change(input,s,{},1000))
  await Promise.all(['One','Two'].map(title=>f.repo.change({action:'pin',workspaceId:'w',sessionKey:'a',title},s,{},1000)))
  assert.equal((await f.repo.view(s)).items.length,2)
  f.data[REMINDERS_KEY]={version:99};await assert.rejects(()=>new ReminderRepository(f.storage).view(s),/保存|저장/)
})

test('저장한 리마인드를 확인한 뒤에도 새 답변과 다른 다음 할 일을 가리지 않는다',async()=>{
  const f=fixture(),s=snapshot();let v=await f.repo.change({action:'pin',workspaceId:'w',sessionKey:'a',title:'Review'},s,{},1000)
  const item=v.items[0];v=await f.repo.change({action:'dismiss',id:item.id,fingerprint:item.fingerprint},s,{},2000)
  assert.equal(v.items.length,0)
  s.workspaces.w.agents[0].lastMessage='A new reply';v=await f.repo.view(s,{},3000)
  assert.equal(v.items.length,1);assert.equal(v.items[0].kind,'resume')
  v=await f.repo.change({action:'pin',workspaceId:'w',sessionKey:'a',title:'Review',minutes:60},s,{},4000)
  const journal={w:{goal:'Next task',nextStep:'A separate saved step',doneWhen:'',note:'',updatedAt:4000,reviewed:null}}
  v=await f.repo.view(s,journal,4000);assert.equal(v.items[0].kind,'next-step');assert.equal(v.upcoming.length,1)
})

test('발췌 앞부분이 같아도 원문 뒷부분이 바뀌면 새 근거로 다시 보여준다',async()=>{
  const f=fixture(),s=snapshot();s.workspaces.w.agents[0].lastMessage='A'.repeat(200)+'old'
  const item=(await f.repo.view(s)).items[0];await f.repo.change({action:'dismiss',id:item.id,fingerprint:item.fingerprint},s)
  s.workspaces.w.agents[0].lastMessage='A'.repeat(200)+'new'
  const next=(await f.repo.view(s)).items[0];assert.equal(next.excerpt,item.excerpt);assert.notEqual(next.fingerprint,item.fingerprint)
})

test('이미지 도구의 완료 문구만 있는 세션을 작업 맥락으로 띄우지 않는다',async()=>{
  const f=fixture(),s=snapshot();s.workspaces.w.agents[0].lastMessage='Viewed image'
  assert.equal((await f.repo.view(s)).items.length,0)
})

test('절대 알림 시각은 시간대·실제 날짜·미래 시각을 검증한다',()=>{
  const now=Date.parse('2026-12-15T09:00:00+09:00')
  assert.equal(reminderTime({at:'2026-12-16T09:00:00+09:00'},now),now+86400_000)
  assert.equal(reminderTime({at:'2026-12-16T00:00:00Z'},now),now+86400_000)
  assert.equal(reminderTime({minutes:30},now),now+1800_000)
  for(const at of ['2026-12-16T09:00:00','2027-02-30T09:00:00+09:00','2026-12-16T24:00:00Z','2026-12-16T09:60:00Z','2026-12-15T00:00:00Z','2029-01-01T00:00:00Z'])assert.throws(()=>reminderTime({at},now))
  assert.throws(()=>reminderTime({at:'2026-12-16T09:00:00+09:00',minutes:30},now))
})

const pin={action:'pin',workspaceId:'w',sessionKey:'a',title:'Review',minutes:1}
test('예약은 재시작 후에도 유지되고 기한 전에 보내지 않으며 동시 실행에도 한 번만 보낸다',async()=>{
  const f=fixture(),s=snapshot();await f.repo.change(pin,s,{},1000)
  const repo=new ReminderRepository(f.storage);let sends=0
  const notify=async()=>{sends++;return {delivered:true}}
  assert.equal(await repo.nextNotificationAt(),61_000)
  assert.equal(await repo.deliverDue(notify,60_999),false)
  assert.deepEqual(await Promise.all([repo.deliverDue(notify,61_000),repo.deliverDue(notify,61_000)]),[true,false])
  assert.equal(sends,1);assert.equal(await repo.nextNotificationAt(),null)
  const reopened=new ReminderRepository(f.storage)
  assert.equal(await reopened.deliverDue(notify,70_000),false)
  assert.equal((await reopened.view(s,{},70_000)).items[0].notification?.state,'delivered')
})

test('알림 끄기·켜기는 예약을 보존하고 취소·지금 보기는 알림을 중단한다',async()=>{
  for(const action of ['dismiss','restore']){
    const f=fixture(),s=snapshot();let v=await f.repo.change(pin,s,{},1000)
    await f.repo.configure({notificationsEnabled:false});assert.equal(await f.repo.nextNotificationAt(),null)
    const notify=async()=>{throw new Error('must not send')}
    assert.equal(await f.repo.deliverDue(notify,61_000),false)
    await f.repo.configure({notificationsEnabled:true});assert.equal(await f.repo.nextNotificationAt(),61_000)
    const item=v.upcoming[0];v=await f.repo.change({action,id:item.id,fingerprint:item.fingerprint},s,{},2000)
    assert.equal(await f.repo.nextNotificationAt(),null);assert.equal(await f.repo.deliverDue(notify,70_000),false)
  }
})

test('발송 전 저장 실패와 워커 중단은 호스트 알림을 호출하지 않는다',async()=>{
  const f=fixture();await f.repo.change(pin,snapshot(),{},1000);let sends=0
  const notify=async()=>{sends++;return {delivered:true}}
  f.fail(true);await assert.rejects(()=>f.repo.deliverDue(notify,61_000));assert.equal(sends,0)
  f.fail(false);assert.equal(await f.repo.deliverDue(notify,61_000,()=>false),false)
  let checks=0;assert.equal(await f.repo.deliverDue(notify,61_000,()=>++checks===1),false)
  assert.equal(sends,0);assert.equal(await f.repo.nextNotificationAt(),61_000)
})

test('실패·불명확 응답은 성공 처리하거나 자동 재시도하지 않고 명시 재시도만 허용한다',async()=>{
  for(const uncertain of [false,true]){
    const f=fixture(),s=snapshot();await f.repo.change(pin,s,{},1000);let sends=0
    const notify=async()=>{sends++;if(uncertain)throw new Error('unknown delivery');return {delivered:false}}
    await f.repo.deliverDue(notify,61_000)
    let item=(await f.repo.view(s,{},61_000)).items[0]
    assert.equal(item.notification?.state,uncertain?'uncertain':'failed')
    assert.equal(await f.repo.deliverDue(notify,62_000),false);assert.equal(sends,1)
    await f.repo.change({action:'retry',id:item.id,fingerprint:item.fingerprint},s,{},63_000)
    assert.equal(await f.repo.deliverDue(async()=>({delivered:true}),63_000),true)
    item=(await f.repo.view(s,{},64_000)).items[0]
    await assert.rejects(()=>f.repo.change({action:'retry',id:item.id,fingerprint:item.fingerprint},s,{},64_000))
  }
})

test('발송 후 저장 실패나 발송 중 재시작은 수신 불명으로 남기고 중복 발송하지 않는다',async()=>{
  const f=fixture(),s=snapshot();await f.repo.change(pin,s,{},1000);let sends=0
  await assert.rejects(()=>f.repo.deliverDue(async()=>{sends++;f.fail(true);return {delivered:true}},61_000))
  assert.equal((await f.repo.view(s,{},61_000)).items[0].notification?.state,'uncertain')
  assert.equal((f.data[REMINDERS_KEY] as any).saved[0].notification.state,'sending')
  f.fail(false);const reopened=new ReminderRepository(f.storage)
  assert.equal((await reopened.view(s,{},62_000)).items[0].notification?.state,'uncertain')
  assert.equal(await reopened.deliverDue(async()=>{sends++;return {delivered:true}},62_000),false);assert.equal(sends,1)
})

test('알림 재예약은 이전 시간을 취소하고 자동 후보는 독립 저장 ID로 바꾼다',async()=>{
  const f=fixture(),s=snapshot(),candidate=(await f.repo.view(s,{},1000)).items[0]
  let v=await f.repo.change({action:'later',id:candidate.id,fingerprint:candidate.fingerprint,minutes:1},s,{},1000)
  const item=v.upcoming[0];assert.notEqual(item.id,candidate.id)
  await f.repo.change({action:'later',id:item.id,fingerprint:item.fingerprint,minutes:5},s,{},2000)
  assert.equal(await f.repo.deliverDue(async()=>{throw new Error('old deadline')},61_000),false)
  assert.equal(await f.repo.nextNotificationAt(),302_000)
  v=await f.repo.view(s,{},2000);const next=v.upcoming[0]
  v=await f.repo.change({action:'dismiss',id:next.id,fingerprint:next.fingerprint},s,{},2000)
  assert.equal(v.items.length,0);assert.equal(new Set(v.dismissed.map(i=>i.id)).size,v.dismissed.length)
})

test('기존 패널 예약을 동의 없이 데스크톱 알림으로 전환하지 않으며 설정 저장 실패는 원상태를 보존한다',async()=>{
  const f=fixture();await f.repo.change(pin,snapshot(),{},1000)
  const raw=f.data[REMINDERS_KEY] as any;delete raw.notificationsEnabled;delete raw.saved[0].notification
  const migrated=new ReminderRepository(f.storage);assert.equal(await migrated.nextNotificationAt(),null)
  assert.equal((await migrated.view(snapshot(),{},1000)).upcoming.length,1)
  f.fail(true);await assert.rejects(()=>migrated.configure({notificationsEnabled:false}))
  assert.equal((await migrated.view(snapshot())).notificationsEnabled,true)
  for(const input of [{notificationsEnabled:1},{notificationsEnabled:false,extra:1},null])await assert.rejects(()=>migrated.configure(input))
})
