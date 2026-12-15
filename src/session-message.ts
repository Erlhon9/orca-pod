import {createHash} from 'node:crypto'
import type {Snapshot} from './model'
import {orcaSessionAddress,relayAccepted,relayTarget} from './relay'

export const SESSION_MESSAGES_KEY='pod.session-messages.v1'
type Attempt={id:string;hash:string;workspaceId:string;sessionKey:string;status:'sending'|'accepted'|'uncertain';at:number}
type Storage={get(key:string):Promise<unknown>;set(key:string,value:unknown):Promise<unknown>}
/** 자유 입력도 한 번만 전달한다. 접수 불명확 상태는 같은 요청으로 다시 보내지 않는다. */
export class SessionMessages {
 private queue:Promise<unknown>=Promise.resolve()
 constructor(private storage:Storage){}
 private async rows():Promise<Attempt[]>{
  const raw=await this.storage.get(SESSION_MESSAGES_KEY)
  if(raw==null)return []
  if(!Array.isArray(raw)||raw.length>200||raw.some(a=>!a||typeof a.id!=='string'||typeof a.hash!=='string'||typeof a.workspaceId!=='string'||typeof a.sessionKey!=='string'||!['sending','accepted','uncertain'].includes(a.status)||!Number.isFinite(a.at)))throw new Error('세션 전달 기록을 읽지 못했습니다')
  return raw
 }
 async send(input:unknown,deps:{snapshot:()=>Promise<Snapshot>;cli:(args:string[])=>Promise<unknown>}):Promise<{status:'accepted'|'uncertain';requestId:string}>{
  const x=input as any
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!['id','workspaceId','sessionKey','text'].includes(k))||typeof x.id!=='string'||!/^[a-zA-Z0-9_-]{8,100}$/.test(x.id)||typeof x.workspaceId!=='string'||typeof x.sessionKey!=='string'||typeof x.text!=='string'||!x.text.trim()||x.text.length>20000)throw new Error('전달할 세션과 메시지를 확인하세요')
  const hash=createHash('sha256').update(JSON.stringify([x.workspaceId,x.sessionKey,x.text])).digest('hex')
  const run=this.queue.catch(()=>{}).then(async()=>{
   const rows=await this.rows(),prior=rows.find(row=>row.id===x.id)
   if(prior){if(prior.hash!==hash)throw new Error('같은 전달 요청의 내용이 바뀌었습니다');return {status:prior.status==='accepted'?'accepted':'uncertain',requestId:x.id} as const}
   const snapshot=await deps.snapshot(),{w,a}=relayTarget(snapshot,x.sessionKey,true)
   if(w.id!==x.workspaceId||w.status==='completed')throw new Error('이어갈 업무의 현재 상태를 확인하세요')
   if(a.state==='blocked'||a.tool?.name==='AskUserQuestion')throw new Error('이 요청은 원래 세션에서 확인해 주세요')
   const address=a.surface==='chat'?orcaSessionAddress(a):null
   if(!address&&(!a.terminal||a.state==='done'||!/^term_[A-Za-z0-9_-]+$/.test(a.terminal)))throw new Error('이 세션의 전달 주소를 확인할 수 없습니다. Orca에서 이어가세요')
   const keep=rows.filter(row=>row.status!=='accepted').concat(rows.filter(row=>row.status==='accepted').slice(-100))
   if(keep.length>=200)throw new Error('확인되지 않은 전달 기록이 많습니다. 원문에서 전달 상태를 확인하세요')
   const attempt:Attempt={id:x.id,hash,workspaceId:w.id,sessionKey:a.key,status:'sending',at:Date.now()};keep.push(attempt)
   await this.storage.set(SESSION_MESSAGES_KEY,keep)
   let status:'accepted'|'uncertain'='uncertain'
   try{const receipt=await deps.cli(address?['agent','send','--id',address,`--text=${x.text}`]:['terminal','send','--terminal',a.terminal!,`--text=${x.text}`,'--enter','--wait-submit','5']);status=relayAccepted(receipt)?'accepted':'uncertain'}catch{}
   attempt.status=status
   // 실패하면 sending 기록이 남아, 재시작 후에도 재전송을 막는다.
   await this.storage.set(SESSION_MESSAGES_KEY,keep)
   return {status,requestId:x.id}
  })
  this.queue=run;return run
 }
}
