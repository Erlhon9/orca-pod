import { createHash } from 'node:crypto'
import type { AgentView, Snapshot, WorkspaceView } from './model'

export interface DecisionProposal {
  sourceVersion:string
  title:string
  summary:string
  evidence:string
  options:{label:string;text:string}[]
  recommended:number|null
  reason:string
}

export function validDecision(value:unknown):value is DecisionProposal {
  const d=value as any,text=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max
  return !!d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).every(k=>['sourceVersion','title','summary','evidence','options','recommended','reason'].includes(k))&&
    typeof d.sourceVersion==='string'&&/^[a-f0-9]{64}$/.test(d.sourceVersion)&&text(d.title,200)&&!!d.title.trim()&&text(d.summary,800)&&!!d.summary.trim()&&text(d.evidence,1600)&&d.evidence.trim().length>=1&&
    Array.isArray(d.options)&&d.options.length>=1&&d.options.length<=4&&d.options.every((o:any)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>['label','text'].includes(k))&&text(o.label,80)&&!!o.label.trim()&&text(o.text,1200)&&!!o.text.trim())&&
    (d.recommended===null||Number.isInteger(d.recommended)&&d.recommended>=0&&d.recommended<d.options.length)&&text(d.reason,400)&&(d.recommended===null||!!d.reason.trim())
}

/** 하트비트가 아니라 실제 요청·답변·도구·세션 상태가 달라지면 결재안을 만료한다. */
export function decisionSourceVersion(work:WorkspaceView,agent:AgentView):string {
  return createHash('sha256').update(JSON.stringify([work.id,work.status,agent.key,agent.state,agent.prompt,agent.lastMessage,agent.tool,agent.since])).digest('hex')
}

export function decisionSource(snapshot:Snapshot,key:string):{work:WorkspaceView;agent:AgentView}|null {
  const matches=Object.values(snapshot.workspaces).flatMap(work=>work.agents.filter(agent=>agent.key===key).map(agent=>({work,agent})))
  if(matches.length!==1)return null
  const {work,agent}=matches[0]
  // 네이티브 질문·권한 화면은 일반 메시지 결재로 우회하지 않는다.
  return work.status==='completed'||!['idle','waiting'].includes(agent.state)||agent.tool?.name==='AskUserQuestion'?null:matches[0]
}

export function decisionProposal(input:unknown,snapshot:Snapshot):{workspaceId:string;sessionKey:string;decision:DecisionProposal} {
  const x=input as any
  const keys=['key','sourceVersion','title','summary','evidence','options','recommended','reason']
  const text=(v:unknown,max:number,min=1)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k))||
    !text(x.key,4096)||!text(x.sourceVersion,64)||!/^[a-f0-9]{64}$/.test(x.sourceVersion)||
    !text(x.title,200)||!text(x.summary,800)||!text(x.evidence,1600)||
    !Array.isArray(x.options)||x.options.length<1||x.options.length>4||
    x.options.some((o:any)=>!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!['label','text'].includes(k))||!text(o.label,80)||!text(o.text,1200))||
    new Set(x.options.map((o:any)=>o.label.trim())).size!==x.options.length||
    !(x.recommended===null||Number.isInteger(x.recommended)&&x.recommended>=0&&x.recommended<x.options.length)||
    !text(x.reason,400,x.recommended===null?0:1))throw new Error('결재안의 질문, 근거와 선택지를 확인하세요')
  const source=decisionSource(snapshot,x.key)
  if(!source||decisionSourceVersion(source.work,source.agent)!==x.sourceVersion)throw new Error('원문이 바뀌었습니다. 최신 답변을 읽고 결재안을 다시 정리하세요')
  if(!source.agent.lastMessage.includes(x.evidence.trim()))throw new Error('결재 근거가 현재 세션 답변에 없습니다')
  return {workspaceId:source.work.id,sessionKey:source.agent.key,decision:{sourceVersion:x.sourceVersion,title:x.title.trim(),summary:x.summary.trim(),evidence:x.evidence.trim(),
    options:x.options.map((o:any)=>({label:o.label.trim(),text:o.text.trim()})),recommended:x.recommended,reason:x.reason.trim()}}
}

export function decisionCurrent(item:{workspaceId:string;sessionKey:string|null;decision?:DecisionProposal},snapshot:Snapshot):boolean {
  const source=item.sessionKey?decisionSource(snapshot,item.sessionKey):null
  return !!source&&source.work.id===item.workspaceId&&!!item.decision&&decisionSourceVersion(source.work,source.agent)===item.decision.sourceVersion
}
