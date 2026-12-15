import { randomUUID } from 'node:crypto'
import type { Snapshot } from './model'
import type { WorkJournal } from './work-memory'

export const REMINDERS_KEY='pod.reminders.v1'
export type ReminderNotification={state:'scheduled'|'sending'|'delivered'|'failed'|'uncertain'|'cancelled';at:number;attemptedAt:number}
export interface ReminderItem {
  id:string; fingerprint:string; kind:'saved'|'next-step'|'resume'
  workspaceId:string; sessionKey:string|null; title:string; excerpt:string; source:string
  sourceAt:number; dueAt:number; available:boolean
  notification:ReminderNotification|null
}
export interface ReminderView { at:number; timezone:string; notificationsEnabled:boolean; items:ReminderItem[]; upcoming:ReminderItem[]; dismissed:ReminderItem[] }
type Saved=Omit<ReminderItem,'fingerprint'|'available'>
type Root={version:1;notificationsEnabled:boolean;saved:Saved[];hidden:Record<string,{fingerprint:string;until:number}>}
type Storage={get(key:string):Promise<unknown>;set(key:string,value:unknown):Promise<unknown>}
const fresh=():Root=>({version:1,notificationsEnabled:true,saved:[],hidden:{}})
const scheduled=(at:number):ReminderNotification=>({state:'scheduled',at,attemptedAt:0})
export function reminderTime(input:Record<string,any>,now:number):number|null{
  if(input.at!==undefined&&input.minutes!==undefined)throw new Error('시각과 분 단위 지연 중 하나만 지정하세요')
  if(input.at!==undefined){
    if(typeof input.at!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(input.at))throw new Error('시간대가 포함된 알림 시각을 지정하세요')
    const time=Date.parse(input.at)
    const day=input.at.slice(0,10),date=new Date(`${day}T00:00:00Z`)
    if(!Number.isFinite(time)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day||time<=now||time-now>366*86400_000)throw new Error('앞으로 1년 안의 알림 시각을 지정하세요')
    return time
  }
  if(input.minutes!==undefined){
    if(!Number.isInteger(input.minutes)||input.minutes<1||input.minutes>525600)throw new Error('다시 볼 시간을 확인하세요')
    return now+input.minutes*60_000
  }
  return null
}
const obj=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const validText=(v:unknown,max:number)=>typeof v==='string'&&v.length>0&&v.length<=max
const fingerprint=(item:Saved,sourceText=''):string=>{
  // 같은 본문의 시각만 갱신된 경우에는 이미 본 내용을 다시 띄우지 않는다.
  const text=JSON.stringify([item.kind,item.workspaceId,item.sessionKey,item.title,item.excerpt,item.source,item.dueAt,sourceText])
  let hash=2166136261;for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619)>>>0
  return `${hash.toString(16)}:${text.length}`
}
const excerpt=(text:string)=>{
  const paragraph=text.split(/\n\s*\n/).find(block=>block.trim()&&!/^#{1,6}[^\n]*$/.test(block.trim())&&!/\|\s*:?-{3}/.test(block))??text
  const plain=paragraph.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*`]/g,'').replace(/^#{1,6}\s*/gm,'').replace(/\s+/g,' ').trim()
  return plain.length>160?`${plain.slice(0,159)}…`:plain
}
function load(value:unknown):Root {
  if(value===undefined||value===null)return fresh()
  if(!obj(value)||value.version!==1||!Array.isArray(value.saved)||value.saved.length>200||!obj(value.hidden)||Object.keys(value.hidden).length>1000)throw new Error('리마인드 저장 내용을 읽지 못했습니다')
  for(const item of value.saved)if(!obj(item)||item.kind!=='saved'||!validText(item.id,8192)||!validText(item.workspaceId,2000)||item.sessionKey!==null&&!validText(item.sessionKey,4096)||!validText(item.title,300)||typeof item.excerpt!=='string'||typeof item.source!=='string'||!Number.isFinite(item.sourceAt)||!Number.isFinite(item.dueAt)||item.dueAt<0)throw new Error('리마인드 저장 내용을 읽지 못했습니다')
  for(const [id,v] of Object.entries(value.hidden))if(!validText(id,8192)||!obj(v)||!validText(v.fingerprint,100)||!Number.isFinite(v.until)||v.until<0)throw new Error('리마인드 저장 내용을 읽지 못했습니다')
  const root=structuredClone(value) as Root
  if(root.notificationsEnabled===undefined)root.notificationsEnabled=true
  if(typeof root.notificationsEnabled!=='boolean')throw new Error('리마인드 저장 내용을 읽지 못했습니다')
  for(const item of root.saved){
    // 이전 버전의 패널 표시 예약을 데스크톱 알림으로 임의 전환하지 않는다.
    if(item.notification===undefined)item.notification=null
    if(item.notification!==null){
      const n=item.notification
      if(!obj(n)||!['scheduled','sending','delivered','failed','uncertain','cancelled'].includes(n.state)||!Number.isFinite(n.at)||!Number.isFinite(n.attemptedAt))throw new Error('리마인드 알림 기록을 읽지 못했습니다')
      // 호출 도중 종료됐으면 수신 여부가 불명확하다. 자동 중복 발송하지 않는다.
      if(n.state==='sending')n.state='uncertain'
    }
  }
  return root
}

function candidates(root:Root,snapshot:Snapshot,journal:WorkJournal):ReminderItem[]{
  const available=(item:Saved)=>{const w=snapshot.workspaces[item.workspaceId];return !!w&&(!item.sessionKey||w.agents.some(a=>a.key===item.sessionKey))}
  const entries:Saved[]=[...root.saved]
  const activeSaved=root.saved.filter(item=>{const hidden=root.hidden[item.id];return !hidden||hidden.fingerprint!==fingerprint(item)||hidden.until!==0})
  for(const work of Object.values(snapshot.workspaces)){
    if(work.status==='completed'||work.status==='on-hold'||work.agents.some(a=>a.state==='working'||a.state==='blocked'||a.tool?.name==='AskUserQuestion'))continue
    const memory=journal[work.id]
    const agent=[...work.agents].filter(a=>a.lastMessage?.trim()&&!/^(Viewed image|Image displayed)\.?$/i.test(a.lastMessage.trim())).sort((a,b)=>b.updatedAt-a.updatedAt||a.key.localeCompare(b.key))[0]
    if(!memory?.nextStep&&!agent)continue
    const kind=memory?.nextStep?'next-step':'resume'
    const sessionKey=kind==='next-step'?null:agent.key
    if(activeSaved.some(item=>item.workspaceId===work.id&&(item.sessionKey===null||item.sessionKey===sessionKey)))continue
    entries.push({id:`resume:${work.id}`,kind,workspaceId:work.id,sessionKey:kind==='next-step'?null:agent.key,
      title:memory?.goal||agent?.title||work.name,excerpt:excerpt(memory?.nextStep||agent.lastMessage),source:`${work.repo} / ${work.name}`,
      sourceAt:kind==='next-step'?memory.updatedAt:agent.updatedAt,dueAt:0,notification:null})
  }
  return entries.map(item=>({...item,fingerprint:fingerprint(item,item.kind==='resume'?snapshot.workspaces[item.workspaceId]?.agents.find(a=>a.key===item.sessionKey)?.lastMessage??'':item.kind==='next-step'?journal[item.workspaceId]?.nextStep??'':''),available:available(item)}))
}

function view(root:Root,snapshot:Snapshot,journal:WorkJournal,now:number):ReminderView {
  const result:ReminderView={at:now,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,notificationsEnabled:root.notificationsEnabled,items:[],upcoming:[],dismissed:[]}
  for(const item of candidates(root,snapshot,journal)){
    const hidden=root.hidden[item.id],same=hidden?.fingerprint===item.fingerprint
    if(same&&hidden.until===0){result.dismissed.push(item);continue}
    const next=same&&hidden.until>0?{...item,dueAt:hidden.until}:item
    ;(next.dueAt>now?result.upcoming:result.items).push(next)
  }
  result.items.sort((a,b)=>Number(b.kind==='saved')-Number(a.kind==='saved')||(a.kind==='saved'&&b.kind==='saved'?a.dueAt-b.dueAt:0)||Number(b.kind==='next-step')-Number(a.kind==='next-step')||b.sourceAt-a.sourceAt||a.id.localeCompare(b.id))
  result.upcoming.sort((a,b)=>a.dueAt-b.dueAt||a.id.localeCompare(b.id))
  return result
}

export class ReminderRepository {
  private root:Root|null=null
  private queue:Promise<unknown>=Promise.resolve()
  constructor(private storage:Storage,private id:()=>string=()=>randomUUID()){}
  private async get(){return this.root??=load(await this.storage.get(REMINDERS_KEY))}
  view(snapshot:Snapshot,journal:WorkJournal={},now=Date.now()):Promise<ReminderView>{
    return this.run(async()=>view(await this.get(),snapshot,journal,now))
  }
  private run<T>(fn:()=>Promise<T>):Promise<T>{const run=this.queue.catch(()=>{}).then(fn);this.queue=run;return run}
  change(input:unknown,snapshot:Snapshot,journal:WorkJournal={},now=Date.now()):Promise<ReminderView>{
    return this.run(async()=>{
      if(!obj(input)||!['pin','later','dismiss','restore','retry'].includes(input.action)||Object.keys(input).some(key=>!['action','id','fingerprint','workspaceId','sessionKey','title','minutes','at'].includes(key)))throw new Error('리마인드 입력을 확인하세요')
      const dueAt=reminderTime(input,now)
      if(input.action==='later'&&dueAt===null)throw new Error('다시 볼 시간을 확인하세요')
      if(!['pin','later'].includes(input.action)&&dueAt!==null)throw new Error('이 동작에는 알림 시간을 지정할 수 없습니다')
      const next=structuredClone(await this.get())
      if(input.action==='pin'){
        if(!validText(input.workspaceId,2000)||input.sessionKey!==null&&!validText(input.sessionKey,4096)||typeof input.title!=='string'||!input.title.trim()||input.title.trim().length>300)throw new Error('리마인드 대상과 내용을 확인하세요')
        const work=snapshot.workspaces[input.workspaceId],agent=work?.agents.find(a=>a.key===input.sessionKey)
        if(!work||input.sessionKey!==null&&!agent)throw new Error('리마인드할 세션을 찾을 수 없습니다')
        const existing=next.saved.find(item=>item.workspaceId===work.id&&item.sessionKey===input.sessionKey&&item.title===input.title.trim())
        if(existing&&next.hidden[existing.id]){delete next.hidden[existing.id];existing.dueAt=dueAt??now;existing.notification=dueAt===null?null:scheduled(dueAt)}
        if(!existing){
          if(next.saved.length>=200)throw new Error('저장한 리마인드가 너무 많습니다')
          next.saved.push({id:this.id(),kind:'saved',workspaceId:work.id,sessionKey:input.sessionKey,title:input.title.trim(),excerpt:'',source:`${work.repo} / ${work.name}`,sourceAt:now,dueAt:dueAt??now,notification:dueAt===null?null:scheduled(dueAt)})
        }
      }else{
        if(!validText(input.id,8192)||!validText(input.fingerprint,100))throw new Error('리마인드 항목을 다시 확인하세요')
        const item=candidates(next,snapshot,journal).find(item=>item.id===input.id)
        if(!item||item.fingerprint!==input.fingerprint)throw new Error('리마인드 내용이 바뀌었습니다. 다시 확인하세요')
        if(input.action==='restore'){
          delete next.hidden[item.id]
          const saved=next.saved.find(saved=>saved.id===item.id);if(saved){saved.dueAt=now;saved.notification=null}
        }else if(input.action==='retry'){
          const saved=next.saved.find(saved=>saved.id===item.id)
          if(!saved||!saved.notification||!['failed','uncertain'].includes(saved.notification.state))throw new Error('다시 보낼 알림을 찾을 수 없습니다')
          saved.notification=scheduled(now)
        }else if(input.action==='later'){
          delete next.hidden[item.id]
          let saved=next.saved.find(saved=>saved.id===item.id)
          if(!saved){
            if(next.saved.length>=200)throw new Error('저장한 리마인드가 너무 많습니다')
            const {fingerprint:_,available:__,...copy}=item
            saved={...copy,id:this.id(),kind:'saved'};next.saved.push(saved)
          }
          saved.dueAt=dueAt!;saved.notification=scheduled(dueAt!)
        }
        else {
          if(!next.hidden[item.id]&&Object.keys(next.hidden).length>=1000)throw new Error('리마인드 보관 한도에 도달했습니다')
          next.hidden[item.id]={fingerprint:item.fingerprint,until:0}
          const saved=next.saved.find(saved=>saved.id===item.id);if(saved?.notification)saved.notification={...saved.notification,state:'cancelled'}
          if(input.action==='dismiss'&&item.kind==='saved'){
            for(const candidate of candidates(next,snapshot,journal))if(candidate.kind!=='saved'&&candidate.workspaceId===item.workspaceId&&(item.sessionKey===null||candidate.sessionKey===item.sessionKey))next.hidden[candidate.id]={fingerprint:candidate.fingerprint,until:0}
          }
        }
      }
      if(Object.keys(next.hidden).length>1000)throw new Error('리마인드 보관 한도에 도달했습니다')
      await this.storage.set(REMINDERS_KEY,next)
      this.root=next
      return view(next,snapshot,journal,now)
    })
  }

  configure(input:unknown):Promise<void>{
    return this.run(async()=>{
      if(!obj(input)||Object.keys(input).length!==1||typeof input.notificationsEnabled!=='boolean')throw new Error('알림 설정을 확인하세요')
      const next=structuredClone(await this.get());next.notificationsEnabled=input.notificationsEnabled
      await this.storage.set(REMINDERS_KEY,next);this.root=next
    })
  }
  nextNotificationAt():Promise<number|null>{
    return this.run(async()=>{
      const root=await this.get();if(!root.notificationsEnabled)return null
      const times=root.saved.flatMap(item=>item.notification?.state==='scheduled'?[item.notification.at]:[])
      return times.length?Math.min(...times):null
    })
  }
  /** Claim before the host call. A crash or ambiguous call never triggers an automatic retry. */
  deliverDue(notify:(item:Readonly<Saved>)=>Promise<{delivered:boolean}>,now=Date.now(),active=()=>true):Promise<boolean>{
    return this.run(async()=>{
      const next=structuredClone(await this.get())
      if(!next.notificationsEnabled||!active())return false
      const item=next.saved.filter(item=>item.notification?.state==='scheduled'&&item.notification.at<=now).sort((a,b)=>a.notification!.at-b.notification!.at)[0]
      if(!item)return false
      item.notification={...item.notification!,state:'sending',attemptedAt:now}
      await this.storage.set(REMINDERS_KEY,next);this.root=next
      if(!active()){
        item.notification={...item.notification,state:'scheduled',attemptedAt:0}
        await this.storage.set(REMINDERS_KEY,next);return false
      }
      let state:'delivered'|'failed'|'uncertain'
      try{state=(await notify(item)).delivered===true?'delivered':'failed'}catch{state='uncertain'}
      const finished=structuredClone(next);finished.saved.find(saved=>saved.id===item.id)!.notification={...item.notification,state}
      try{await this.storage.set(REMINDERS_KEY,finished);this.root=finished}
      catch(error){item.notification={...item.notification,state:'uncertain'};throw error}
      return true
    })
  }
}
