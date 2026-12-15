import assert from 'node:assert/strict'
import {test} from 'node:test'
import {ReminderScheduler} from './reminder-scheduler'
import {ReminderRepository} from './reminders'
import type {Snapshot} from './model'

const flush=()=>new Promise<void>(resolve=>setImmediate(resolve))
async function setup(){
  let now=1000,sends=0,changes=0,errors=0
  const data:Record<string,unknown>={},timers=new Map<ReturnType<typeof setTimeout>,{callback:()=>void,delay:number}>()
  const repository=new ReminderRepository({get:async key=>data[key],set:async(key,value)=>{data[key]=structuredClone(value)}})
  const snapshot={workspaces:{w:{id:'w',name:'Work',repo:'Repo',agents:[]}}} as unknown as Snapshot
  const scheduler=new ReminderScheduler(repository,{
    now:()=>now,
    setTimer:(callback,delay)=>{const id={unref(){}} as ReturnType<typeof setTimeout>;timers.set(id,{callback,delay});return id},
    clearTimer:id=>{timers.delete(id)},notify:async()=>{sends++;return {delivered:true}},changed:()=>{changes++},error:()=>{errors++}
  })
  const fire=async()=>{const [id,timer]=[...timers][0];timers.delete(id);timer.callback();await flush()}
  const pin=(minutes=1)=>repository.change({action:'pin',workspaceId:'w',sessionKey:null,title:'Remember',minutes},snapshot,{},now)
  return {repository,scheduler,timers,pin,fire,now:(value:number)=>{now=value},counts:()=>({sends,changes,errors})}
}

test('패널 없이 예약 시각에 보내고 예약이 없으면 타이머를 남기지 않는다',async()=>{
  const f=await setup();f.scheduler.start();await flush();assert.equal(f.timers.size,0)
  await f.pin();await f.scheduler.refresh();assert.equal(f.timers.size,1);assert.equal([...f.timers.values()][0].delay,60_000)
  f.now(61_000);await f.fire();assert.deepEqual(f.counts(),{sends:1,changes:1,errors:0});assert.equal(f.timers.size,0)
  await f.scheduler.stop()
})

test('잠자기 후 늦게 실행되어도 한 번만 보내고 여러 갱신은 타이머 하나로 합친다',async()=>{
  const f=await setup();await f.pin(120);f.scheduler.start();await flush()
  await Promise.all([f.scheduler.refresh(),f.scheduler.refresh(),f.scheduler.refresh()]);assert.equal(f.timers.size,1)
  f.now(8_000_000);await f.fire();assert.equal(f.counts().sends,1);assert.equal(f.timers.size,0)
  await f.scheduler.stop()
})

test('알림 끄기와 워커 종료는 타이머를 제거하고 다시 켜면 밀린 예약을 처리한다',async()=>{
  const f=await setup();await f.pin();f.scheduler.start();await flush()
  await f.repository.configure({notificationsEnabled:false});await f.scheduler.refresh();assert.equal(f.timers.size,0)
  f.now(70_000);await f.repository.configure({notificationsEnabled:true});await f.scheduler.refresh()
  assert.equal([...f.timers.values()][0].delay,0)
  const callback=[...f.timers.values()][0].callback;await f.scheduler.stop();callback();await flush()
  assert.equal(f.counts().sends,0);assert.equal(f.timers.size,0)
  f.scheduler.start();await flush();await f.fire();assert.equal(f.counts().sends,1);await f.scheduler.stop()
})

test('앞당겨진 타이머와 시스템 시각 역행은 기한 전에 보내지 않는다',async()=>{
  const f=await setup();await f.pin();f.scheduler.start();await flush();f.now(0);await f.fire()
  assert.equal(f.counts().sends,0);assert.equal([...f.timers.values()][0].delay,60_000)
  f.now(61_000);await f.fire();assert.equal(f.counts().sends,1);await f.scheduler.stop()
})
