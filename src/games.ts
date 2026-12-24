import type {Snapshot,WorkspaceView} from './model'
import {workFingerprint} from './work-memory'
export type GameTheme='cats'|'rail'|'harbor'
export interface GameSettings {enabled:boolean;race:boolean;bombs:boolean;fire:boolean;theme:GameTheme;parallel:number;budgetMinutes:number;reducedMotion:boolean}
export const DEFAULT_GAMES:GameSettings={enabled:false,race:true,bombs:false,fire:false,theme:'cats',parallel:3,budgetMinutes:30,reducedMotion:false}
export interface GameJob {id:string;workspaceId:string;branch:string;name:string;repoId:string;status:string;firstAt:number;startedAt:number|null;completedAt:number|null;working:boolean;present:boolean;lane:number;sourceVersion:string;basis:string}
export interface GameEstimate {minutes:number|null;reason:string;rank:number;sourceVersion:string;basis:string;at:number}
export interface BombClock {workspaceId:string;sessionKey:string;branch:string;prompt:string;reply:string;working:boolean;eligible:boolean;armed:boolean;baselineReply:string;startedAt:number|null;elapsedMs:number;burstShown:boolean;cycle:number;paused?:boolean}
export interface GameState {settings:GameSettings;jobs:GameJob[];estimates:Record<string,GameEstimate>;order:string[];lanes:Record<string,number>;clocks:Record<string,BombClock>}
export const GAME_KEY='pod.games.v1'
export const gameJobId=(w:Pick<WorkspaceView,'id'|'branch'>)=>JSON.stringify([w.id,w.branch])
export const gameClockId=(workspaceId:string,sessionKey:string)=>JSON.stringify([workspaceId,sessionKey])
const stamp=(text:string)=>{let n=2166136261;for(let i=0;i<text.length;i++)n=Math.imul(n^text.charCodeAt(i),16777619)>>>0;return n.toString(36)+':'+text.length}
export const gameEstimateBasis=(w:WorkspaceView)=>stamp(JSON.stringify([w.branch,w.name,w.comment,w.agents.map(a=>[a.key,a.prompt])]))
const initial=():GameState=>({settings:{...DEFAULT_GAMES},jobs:[],estimates:{},order:[],lanes:{},clocks:{}})
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v)
export function gameSettings(value:unknown):GameSettings {
 if(!object(value)||Object.keys(value).some(k=>!Object.hasOwn(DEFAULT_GAMES,k)))throw new Error('게임 설정을 확인하세요')
 const s={...DEFAULT_GAMES,...value}
 if(['enabled','race','bombs','fire','reducedMotion'].some(k=>typeof s[k as keyof GameSettings]!=='boolean')||!['cats','rail','harbor'].includes(s.theme)||!Number.isInteger(s.parallel)||s.parallel<1||s.parallel>32||!Number.isInteger(s.budgetMinutes)||s.budgetMinutes<1||s.budgetMinutes>1440)throw new Error('게임 설정을 확인하세요')
 return s
}
export function bombElapsed(clock:BombClock,now:number):number{return clock.elapsedMs+(clock.startedAt===null?0:Math.max(0,now-clock.startedAt))}
function pauseClocks(state:GameState,now:number){for(const clock of Object.values(state.clocks)){clock.elapsedMs=bombElapsed(clock,now);clock.paused=clock.armed&&(clock.startedAt!==null||clock.paused===true);clock.startedAt=null}}

function validateState(s:GameState):void{
 const time=(v:unknown)=>v===null||typeof v==='number'&&Number.isFinite(v)&&v>=0
 if(s.jobs.length>5000||s.order.length>5000||Object.keys(s.clocks).length>5000||Object.keys(s.estimates).length>5000||Object.keys(s.lanes).length>5000||s.jobs.some(j=>!object(j)||['id','workspaceId','branch','name','repoId','status','sourceVersion','basis'].some(k=>typeof (j as unknown as Record<string,unknown>)[k]!=='string')||!Number.isFinite(j.firstAt)||!time(j.startedAt)||!time(j.completedAt)||typeof j.working!=='boolean'||typeof j.present!=='boolean'||!Number.isInteger(j.lane)||j.lane<0||j.lane>4999)||s.order.some(id=>typeof id!=='string')||Object.values(s.lanes).some(n=>!Number.isInteger(n)||n<0||n>4999)||Object.values(s.estimates).some(e=>!object(e)||!(e.minutes===null||Number.isInteger(e.minutes)&&e.minutes>=1&&e.minutes<=1440)||typeof e.reason!=='string'||typeof e.basis!=='string'||typeof e.sourceVersion!=='string'||!Number.isInteger(e.rank)||!Number.isFinite(e.at))||Object.values(s.clocks).some(c=>!object(c)||['workspaceId','sessionKey','branch','prompt','reply','baselineReply'].some(k=>typeof (c as unknown as Record<string,unknown>)[k]!=='string')||['working','eligible','armed','burstShown'].some(k=>typeof (c as unknown as Record<string,unknown>)[k]!=='boolean')||!time(c.startedAt)||!Number.isInteger(c.cycle)||c.cycle<0||!Number.isFinite(c.elapsedMs)||c.elapsedMs<0))throw new Error('게임 기록을 읽지 못했습니다')
}

export class GamesRepository {
 private queue:Promise<unknown>=Promise.resolve()
 private legacyEnabled:boolean|null=null
 constructor(private storage:{get(key:string):Promise<unknown>;set(key:string,value:unknown):Promise<unknown>}){}
 private run<T>(job:(state:GameState)=>Promise<T>):Promise<T>{const run=this.queue.catch(()=>{}).then(async()=>{const raw=await this.storage.get(GAME_KEY);if(raw!=null&&(!object(raw)||!Array.isArray(raw.jobs)||!object(raw.clocks)||!object(raw.estimates)||!Array.isArray(raw.order)||!object(raw.lanes)))throw new Error('게임 기록을 읽지 못했습니다');const state=raw==null?initial():structuredClone(raw) as GameState;if(raw==null){if(this.legacyEnabled===null){const legacy=await this.storage.get('pod.prefs');this.legacyEnabled=object(legacy)&&legacy.taskRace===true}state.settings.enabled=this.legacyEnabled}state.settings=gameSettings(state.settings);validateState(state);return job(state)});this.queue=run;return run}
 view():Promise<GameState>{return this.run(async s=>s)}
 configure(input:unknown,now=Date.now()):Promise<GameState>{if(!object(input))throw new Error('게임 설정을 확인하세요');return this.run(async s=>{const settings=gameSettings({...s.settings,...input});if(!settings.enabled||!settings.bombs)pauseClocks(s,now);else if(!s.settings.enabled||!s.settings.bombs)for(const c of Object.values(s.clocks))if(c.armed&&!c.working&&(c.paused===true||c.elapsedMs>0)){c.startedAt=now;c.paused=false};s.settings=settings;await this.storage.set(GAME_KEY,s);return s})}
 observe(snap:Snapshot):Promise<boolean>{return this.run(async s=>{
  if(!s.settings.enabled)return false
  const before=JSON.stringify(s),now=snap.at
  if(!Number.isFinite(now)||now<=0)throw new Error('게임 기록 시각을 확인하세요')
  for(const j of s.jobs)j.present=false
  const clockIds=new Set<string>()
  for(const w of Object.values(snap.workspaces)){
   const id=gameJobId(w);let j=s.jobs.find(j=>j.id===id)
   if(!j&&w.status==='completed')continue
   if(!j){j={id,workspaceId:w.id,branch:w.branch,name:w.name,repoId:w.repoId,status:w.status,firstAt:now,startedAt:null,completedAt:w.status==='completed'?now:null,working:false,present:true,lane:0,sourceVersion:workFingerprint(w),basis:gameEstimateBasis(w)};s.jobs.push(j)}
   j.sourceVersion=workFingerprint(w);j.basis=gameEstimateBasis(w);j.name=w.name;j.status=w.status;j.present=true;j.working=w.status!=='completed'&&w.agents.some(a=>a.state==='working');if(j.working&&j.startedAt===null){j.startedAt=now;const used=new Set(s.jobs.filter(other=>other.id!==j!.id&&other.working&&other.completedAt===null).map(other=>other.lane));j.lane=[0,1,2].find(lane=>!used.has(lane))??0;}if(w.status==='completed')j.completedAt??=now;else if(j.completedAt!==null){j.completedAt=null;j.startedAt=null}
   for(const a of w.agents){if(a.type!=='claude')continue;const key=gameClockId(w.id,a.key);clockIds.add(key);let c=s.clocks[key]
    if(!c||c.branch!==w.branch){s.clocks[key]={workspaceId:w.id,sessionKey:a.key,branch:w.branch,prompt:stamp(a.prompt),reply:stamp(a.lastMessage),working:a.state==='working',eligible:!!a.prompt&&a.state==='working',armed:false,cycle:0,paused:false,baselineReply:stamp(a.lastMessage),startedAt:null,elapsedMs:0,burstShown:false};continue}
    const fastReply=c.prompt!==stamp(a.prompt)&&a.state==='idle'&&!!a.lastMessage&&stamp(a.lastMessage)!==c.reply
    const oldReply=c.reply
    const newRequest=c.prompt!==stamp(a.prompt)||a.state==='working'&&!c.working
    if(newRequest){c.cycle++;c.armed=false;c.paused=false;c.baselineReply=fastReply?oldReply:stamp(a.lastMessage);c.startedAt=null;c.elapsedMs=0;c.burstShown=false;c.eligible=!!a.prompt&&(a.state==='working'||fastReply);c.prompt=stamp(a.prompt)}
    const asking=a.state==='blocked'||a.tool?.name==='AskUserQuestion'||a.interrupted||w.status==='completed'
    if(asking){c.startedAt=null;c.elapsedMs=0;c.eligible=false;c.armed=false;c.paused=false}
    else if(a.state==='working'){c.startedAt=null;c.elapsedMs=0;c.eligible=!!a.prompt}
    else if(c.eligible&&(c.working||fastReply)&&!!a.lastMessage&&stamp(a.lastMessage)!==c.baselineReply&&(a.state==='idle'||a.state==='done'||a.state==='waiting'&&!a.tool)){c.armed=s.settings.bombs;c.paused=false;c.startedAt=s.settings.bombs?now:null}
    c.reply=stamp(a.lastMessage);c.working=a.state==='working'
   }
  }
  for(const key of Object.keys(s.clocks))if(!clockIds.has(key))delete s.clocks[key]
  const occupied=new Set<number>()
  for(const j of s.jobs.filter(j=>j.present&&j.working&&j.completedAt===null)){
   if(occupied.has(j.lane)){let lane=0;while(occupied.has(lane))lane++;j.lane=lane}
   occupied.add(j.lane)
  }
  const open=s.jobs.filter(j=>j.completedAt===null);if(open.length>5000)throw new Error('게임 업무가 너무 많습니다');const room=Math.max(0,1000-open.length);s.jobs=[...(room?s.jobs.filter(j=>j.completedAt!==null).slice(-room):[]),...open];const ids=new Set(s.jobs.map(j=>j.id));s.order=s.order.filter(id=>ids.has(id));for(const field of [s.estimates,s.lanes])for(const id of Object.keys(field))if(!ids.has(id))delete field[id]
  const changed=before!==JSON.stringify(s);if(changed)await this.storage.set(GAME_KEY,s);return changed
 })}
 move(input:unknown):Promise<GameState>{return this.run(async s=>{
  if(!object(input)||Object.keys(input).some(k=>!['id','lane','anchor','side'].includes(k))||typeof input.id!=='string'||!Number.isInteger(input.lane)||input.lane<0||input.lane>=gameCapacity(s)||!(input.anchor===null||typeof input.anchor==='string')||!['before','after'].includes(input.side))throw new Error('업무 이동 위치를 확인하세요')
  const job=s.jobs.find(j=>j.id===input.id);if(!job||!job.present||job.working||job.completedAt!==null)throw new Error('대기 업무만 옮길 수 있습니다')
  const ordered=orderedJobs(s).filter(j=>j.present&&j.completedAt===null&&!j.working).map(j=>j.id),old=ordered.indexOf(job.id);if(old>=0)ordered.splice(old,1)
  if(input.anchor===input.id)throw new Error('같은 업무를 이동 기준으로 쓸 수 없습니다')
  let index=input.anchor===null?ordered.length:ordered.indexOf(input.anchor);if(index<0)throw new Error('이동 기준 업무를 다시 확인하세요');if(input.anchor!==null&&input.side==='after')index++
  ordered.splice(index,0,job.id);s.order=ordered;s.lanes[job.id]=input.lane;await this.storage.set(GAME_KEY,s);return s
 })}
 plan(input:unknown,snap:Snapshot,active:()=>boolean=()=>true):Promise<GameState>{return this.run(async s=>{
  if(!active())throw new Error('관제가 종료됨')
  if(!object(input)||Object.keys(input).some(k=>k!=='items')||!Array.isArray(input.items)||input.items.length<1||input.items.length>200)throw new Error('작업 예상안을 확인하세요')
  const changes:Record<string,GameEstimate>={}
  for(const item of input.items){if(!object(item)||Object.keys(item).some(k=>!['workspaceId','sourceVersion','minutes','reason','rank'].includes(k))||typeof item.workspaceId!=='string'||typeof item.sourceVersion!=='string'||typeof item.reason!=='string'||!item.reason.trim()||item.reason.length>400||!Number.isInteger(item.rank)||item.rank<0||item.rank>10000||!(item.minutes===null||Number.isInteger(item.minutes)&&item.minutes>=1&&item.minutes<=1440))throw new Error('작업 예상안을 확인하세요');const w=Object.hasOwn(snap.workspaces,item.workspaceId)?snap.workspaces[item.workspaceId]:null;if(!w||w.status==='completed'||workFingerprint(w)!==item.sourceVersion)throw new Error('업무 내용이 변경됐습니다. 다시 확인하세요');if(Object.hasOwn(changes,gameJobId(w)))throw new Error('중복 업무를 확인하세요');changes[gameJobId(w)]={minutes:item.minutes,reason:item.reason,rank:item.rank,sourceVersion:item.sourceVersion,basis:gameEstimateBasis(w),at:snap.at}}
  if(!active())throw new Error('관제가 종료됨');Object.assign(s.estimates,changes);await this.storage.set(GAME_KEY,s);return s
 })}
 acknowledge(input:unknown):Promise<GameState>{return this.run(async s=>{if(!Array.isArray(input)||input.length>1000||input.some(x=>!object(x)||Object.keys(x).some(k=>!['id','cycle'].includes(k))||typeof x.id!=='string'||!Number.isInteger(x.cycle)||x.cycle<0))throw new Error('게임 효과를 확인하세요');for(const item of input){const c=Object.hasOwn(s.clocks,item.id)?s.clocks[item.id]:null;if(c&&c.cycle===item.cycle&&c.armed&&!c.working)c.burstShown=true}await this.storage.set(GAME_KEY,s);return s})}

}
export function gameCapacity(s:GameState):number{return Math.max(s.settings.parallel,s.jobs.filter(j=>j.present&&j.working&&j.completedAt===null).length)}
export function orderedJobs(s:GameState):GameJob[]{const positions=new Map(s.order.map((id,i)=>[id,i]));return [...s.jobs].sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity)||(s.estimates[a.id]?.rank??9999)-(s.estimates[b.id]?.rank??9999)||a.firstAt-b.firstAt||a.id.localeCompare(b.id))}
export interface ScheduledJob {job:GameJob;lane:number;start:number;end:number;unknown:boolean;actual:boolean}
/** 미추정 너비는 화면 배치용이며 전체 종료 시각 계산에 사용하지 않는다. */
export function scheduleGames(s:GameState,now:number):{items:ScheduledJob[];finishAt:number|null;unknown:number;origin:number;end:number;overflow:number}{
 const all=orderedJobs(s),origin=Math.min(now,...all.filter(j=>j.startedAt!==null).map(j=>j.startedAt!)),items:ScheduledJob[]=[],runningAll=all.filter(j=>j.working&&j.completedAt===null&&j.present),running=runningAll,overflow=0,slots=Math.max(gameCapacity(s),...all.map(j=>(j.lane??0)+1)),ends=Array(slots).fill(now);let unknown=0
 for(const j of all.filter(j=>!j.present&&j.completedAt===null)){unknown++;items.push({job:j,lane:j.lane??0,start:j.startedAt??j.firstAt,end:now,unknown:true,actual:true})}
 for(const j of all.filter(j=>j.completedAt!==null)){const lane=j.lane??0;items.push({job:j,lane:Math.min(slots-1,lane),start:j.startedAt??j.completedAt!,end:Math.max(j.startedAt??j.completedAt!,j.completedAt!),unknown:false,actual:true})}
 for(const [lane,j] of running.entries()){const minutes=(s.estimates[j.id]?.basis===j.basis?s.estimates[j.id]?.minutes:null),missing=minutes==null||j.status==='on-hold';unknown+=Number(missing);const start=j.startedAt??now,end=missing?now+15*60000:Math.max(now+60000,(s.estimates[j.id]?.at??start)+minutes*60000);ends[lane]=end;items.push({job:j,lane,start,end,unknown:missing,actual:true})}
 for(const j of all.filter(j=>!running.some(r=>r.id===j.id)&&j.completedAt===null&&j.present)){const minutes=(s.estimates[j.id]?.basis===j.basis?s.estimates[j.id]?.minutes:null),missing=minutes==null||j.status==='on-hold';unknown+=Number(missing);const max=gameCapacity(s),manual=s.lanes[j.id],lane=manual!==undefined&&manual<max?manual:ends.indexOf(Math.min(...ends.slice(0,max))),start=ends[lane],end=start+(minutes??15)*60000;ends[lane]=end;items.push({job:j,lane,start,end,unknown:missing,actual:false})}
 return {items,overflow,finishAt:unknown||overflow?null:Math.max(now,...ends),unknown,origin,end:Math.max(now+60000,...items.map(x=>x.end))}
}
