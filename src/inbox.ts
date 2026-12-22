// 알림함은 현재 상태가 아니라 관측 이후 새로 생긴 변화만 보관한다.
// 에이전트의 답변과 PR 상태는 각각 보고/관측일 뿐, 배포나 업무 완료를 뜻하지 않는다.
import type { Snapshot, WorkspaceView } from './model'

export const INBOX_KEY='pod.inbox.v1'
const MAX_ITEMS=200,MAX_SOURCES=1000,MAX_CURSORS=1000,MAX_TEXT=1600

export type InboxKind='reply'|'waiting'|'session-ended'|'pr-checks'|'pr-merged'|'workspace-completed'|'reminder'
export interface InboxItem {id:string;kind:InboxKind;title:string;body:string;workspaceId:string|null;sessionKey:string|null;at:number;read:boolean;source:string}
export interface InboxView {items:InboxItem[];unread:number}
interface AgentCursor {state:string;turn:string;reported:string;reportedTurn:string;notifiedTurn:string|null}
interface Cursor {status:string;statusRevision:number;pr:string;prState:string|null;prNumber:number|null;prChecks:string|null;prRevision:number;agents:Record<string,AgentCursor>}
interface InboxRoot {version:1;initialized:boolean;cursors:Record<string,Cursor>;sources:string[];items:InboxItem[]}
export interface InboxStorage {get(key:string):Promise<unknown>;set(key:string,value:unknown):Promise<unknown>}

const hash=(value:unknown)=>{
  const text=JSON.stringify(value);let h=2166136261
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619)>>>0
  return `${h.toString(36)}:${text.length}`
}
const text=(value:unknown,max=MAX_TEXT)=>typeof value==='string'?value.trim().slice(0,max):''
const at=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>0?value:0
const cursor=(w:WorkspaceView,previous?:Cursor):Cursor=>{const pr=hash(w.pr&&[w.pr.number,w.pr.state,w.pr.checks]);return {status:w.status,statusRevision:previous?(previous.status===w.status?previous.statusRevision:previous.statusRevision+1):0,pr,prState:w.pr?.state??null,prNumber:w.pr?.number??null,prChecks:w.pr?.checks??null,prRevision:previous?(previous.pr===pr?previous.prRevision:previous.prRevision+1):0,agents:Object.fromEntries(w.agents.map(a=>{
  const message=hash(a.lastMessage),turn=hash([a.since,a.prompt])
  // 작업 중에는 스트리밍 조각을 보고한 것으로 바꾸지 않는다. 비작업 상태에서만 확정한다.
  const old=previous?.agents[a.key]
  return [a.key,{state:a.state,turn,reported:old?.reported??message,reportedTurn:old?.reportedTurn??turn,notifiedTurn:old?.notifiedTurn??null}]
}))}}
const empty=():InboxRoot=>({version:1,initialized:false,cursors:{},sources:[],items:[]})

function readRoot(raw:unknown):InboxRoot {
  if(raw==null)return empty()
  const root=structuredClone(raw) as InboxRoot
  if(root.version!==1||typeof root.initialized!=='boolean'||!root.cursors||Array.isArray(root.cursors)||Object.keys(root.cursors).length>MAX_CURSORS||Object.values(root.cursors).some(c=>!c||typeof c.status!=='string'||!(c.statusRevision==null||Number.isInteger(c.statusRevision)&&c.statusRevision>=0)||typeof c.pr!=='string'||!(c.prState==null||typeof c.prState==='string')||!(c.prRevision==null||Number.isInteger(c.prRevision)&&c.prRevision>=0)||!c.agents||Array.isArray(c.agents)||Object.values(c.agents).some(a=>!a||typeof a.state!=='string'||typeof a.turn!=='string'||typeof a.reported!=='string'||!(a.reportedTurn==null||typeof a.reportedTurn==='string')||!(a.notifiedTurn==null||typeof a.notifiedTurn==='string')))||!Array.isArray(root.sources)||root.sources.length>MAX_SOURCES||!Array.isArray(root.items)||root.items.length>MAX_ITEMS||root.sources.some(s=>typeof s!=='string')||root.items.some(i=>!i||typeof i.id!=='string'||!['reply','waiting','session-ended','pr-checks','pr-merged','workspace-completed','reminder'].includes(i.kind)||typeof i.title!=='string'||typeof i.body!=='string'||!(i.workspaceId===null||typeof i.workspaceId==='string')||!(i.sessionKey===null||typeof i.sessionKey==='string')||!Number.isFinite(i.at)||typeof i.read!=='boolean'||typeof i.source!=='string'))throw new Error('알림함을 읽지 못했습니다')
  for(const current of Object.values(root.cursors)){
    if(!(current.prNumber==null||Number.isInteger(current.prNumber)&&current.prNumber>0)||!(current.prChecks==null||typeof current.prChecks==='string'))throw new Error('알림함을 읽지 못했습니다')
    current.statusRevision??=0;current.prState??=null;current.prNumber??=null;current.prChecks??=null;current.prRevision??=0
    for(const agent of Object.values(current.agents)){agent.reportedTurn??=agent.turn;agent.notifiedTurn??=null}
  }
  return root
}
function validRecord(input:unknown):Omit<InboxItem,'read'|'source'> {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('알림 내용을 확인하세요')
  const value=input as Record<string,unknown>
  if(Object.keys(value).some(k=>!['id','kind','title','body','workspaceId','sessionKey','at'].includes(k))||typeof value.id!=='string'||!value.id||value.id.length>300||!['reply','waiting','session-ended','pr-checks','pr-merged','workspace-completed','reminder'].includes(value.kind as string)||!text(value.title,240)||!(value.workspaceId===null||typeof value.workspaceId==='string'&&value.workspaceId.length<=2000)||!(value.sessionKey===null||typeof value.sessionKey==='string'&&value.sessionKey.length<=2000)||!at(value.at))throw new Error('알림 내용을 확인하세요')
  return {id:value.id,kind:value.kind as InboxKind,title:text(value.title,240),body:text(value.body),workspaceId:value.workspaceId as string|null,sessionKey:value.sessionKey as string|null,at:value.at as number}
}

export class InboxRepository {
  private root:InboxRoot|null=null
  private queue:Promise<unknown>=Promise.resolve()
  constructor(private storage:InboxStorage){}
  private async load(){if(this.root)return this.root;return this.root=readRoot(await this.storage.get(INBOX_KEY))}
  private serial<T>(job:()=>Promise<T>):Promise<T>{const run=this.queue.catch(()=>{}).then(job);this.queue=run;return run}
  private async save(root:InboxRoot){await this.storage.set(INBOX_KEY,root);this.root=root}
  private append(root:InboxRoot,item:Omit<InboxItem,'read'|'source'>,source:string):boolean {
    if(root.sources.includes(source)||root.items.some(old=>old.id===item.id))return false
    root.sources.push(source);if(root.sources.length>MAX_SOURCES)root.sources.splice(0,root.sources.length-MAX_SOURCES)
    root.items.push({...item,read:false,source});if(root.items.length>MAX_ITEMS)root.items.splice(0,root.items.length-MAX_ITEMS)
    return true
  }
  async observe(snap:Snapshot):Promise<boolean>{return this.serial(async()=>{
    if(!Number.isFinite(snap.at)||snap.at<=0)throw new Error('알림 시각을 확인하세요')
    const root=structuredClone(await this.load());let changed=false
    const workspaces=Object.values(snap.workspaces).sort((a,b)=>b.lastActivityAt-a.lastActivityAt||a.id.localeCompare(b.id)).slice(0,MAX_CURSORS)
    const ids=new Set(workspaces.map(w=>w.id));let cursorChanged=false
    for(const id of Object.keys(root.cursors))if(!ids.has(id)){delete root.cursors[id];cursorChanged=true}
    for(const w of workspaces){
      const previous=root.cursors[w.id],current=cursor(w,previous)
      if(root.initialized&&previous){
        const add=(kind:InboxKind,title:string,body:string,sessionKey:string|null,part:unknown)=>{const source=hash([w.id,kind,part]);changed=this.append(root,{id:hash([source,snap.at]),kind,title,body:text(body),workspaceId:w.id,sessionKey,at:snap.at},source)||changed}
        if(previous.status!==current.status&&w.status==='completed')add('workspace-completed','작업 완료 상태로 변경됨',`${previous.status} → ${w.status}`,null,['status',current.statusRevision])
        if(previous.pr!==current.pr&&w.pr){
          if((previous.prNumber!==current.prNumber||previous.prChecks!==current.prChecks)&&w.pr.checks==='success')add('pr-checks','PR 검사 통과 확인',`PR #${w.pr.number} · ${w.pr.state} · ${w.pr.checks}${w.pr.url?'\n'+w.pr.url:''}`,null,['checks',w.pr.number,current.prRevision])
          if((previous.prNumber!==current.prNumber||previous.prState!=='merged')&&w.pr.state==='merged')add('pr-merged','PR 병합 상태 변경',`PR #${w.pr.number} · ${w.pr.state}${w.pr.url?'\n'+w.pr.url:''}`,null,['merged',w.pr.number,current.prRevision])
        }
        for(const agent of w.agents){const old=previous.agents[agent.key],next=current.agents[agent.key];if(!old)continue
          const message=hash(agent.lastMessage),settled=next.state!=='working',freshReply=settled&&!!agent.lastMessage.trim()&&(old.reportedTurn!==next.turn||old.reported!==message)
          if(freshReply){add('reply','새 답변',agent.lastMessage,agent.key,['reply',agent.key,next.turn,message]);next.reported=message;next.reportedTurn=next.turn;next.notifiedTurn=next.turn}
          // 답변이 있으면 상태 알림은 같은 사건을 두 번 보이지 않는다. source는 turn마다 새로 만든다.
          else if(old.notifiedTurn!==next.turn&&old.state==='working'&&next.state==='waiting')add('waiting','세션이 대기 상태로 전환됨',agent.title,agent.key,['state',agent.key,next.turn,next.state])
          else if(old.notifiedTurn!==next.turn&&old.state==='working'&&next.state==='done')add('session-ended','세션이 종료됨',agent.title,agent.key,['state',agent.key,next.turn,next.state])
        }
      }
      if(JSON.stringify(previous)!==JSON.stringify(current)){root.cursors[w.id]=current;cursorChanged=true}
    }
    const needsSave=!root.initialized||changed||cursorChanged
    root.initialized=true
    if(needsSave)await this.save(root);else this.root=root
    return changed
  })}
  async view():Promise<InboxView>{return this.serial(async()=>{const root=await this.load(),items=[...root.items].sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id));return {items,unread:items.filter(i=>!i.read).length}})}
  async change(input:{id:string;read:boolean}|{ids:string[];read:true}):Promise<InboxView>{return this.serial(async()=>{
    if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('알림 상태를 확인하세요')
    const bulk='ids' in input
    if(bulk?Object.keys(input).some(k=>!['ids','read'].includes(k))||input.read!==true||!Array.isArray(input.ids)||input.ids.length>MAX_ITEMS||input.ids.some(id=>typeof id!=='string'||!id||id.length>300):Object.keys(input).some(k=>!['id','read'].includes(k))||typeof input.id!=='string'||input.id.length>300||typeof input.read!=='boolean')throw new Error('알림 상태를 확인하세요')
    const root=structuredClone(await this.load()),ids=new Set(bulk?input.ids:[input.id])
    if(!bulk&&!root.items.some(item=>ids.has(item.id)))throw new Error('알림을 찾지 못했습니다')
    let changed=false
    for(const item of root.items)if(ids.has(item.id)&&item.read!==input.read){item.read=input.read;changed=true}
    if(changed)await this.save(root);else this.root=root
    const items=[...root.items].sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id));return {items,unread:items.filter(i=>!i.read).length}
  })}
  async record(input:unknown):Promise<boolean>{return this.serial(async()=>{const item=validRecord(input),root=structuredClone(await this.load()),changed=this.append(root,item,`record:${item.id}`);if(changed)await this.save(root);else this.root=root;return changed})}
}
