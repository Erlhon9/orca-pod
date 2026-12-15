import type { AgentView, WorkspaceView } from './model'

export const FLOW_STAGES = ['waiting', 'working', 'review', 'decision', 'result'] as const
export type FlowStage = typeof FLOW_STAGES[number]
type Signal = { workspaceId:string; sessionKey?:string|null; kind?:string; deliveryStatus?:string; state?:string }
export type FlowObservation = { stage:FlowStage; kind:string; live:boolean }

/** A position reflects one observed signal, not proof that earlier stages passed. */
export function flowObservation(work:WorkspaceView, items:Signal[], recent:Signal[], sessionKey?:string|null):FlowObservation {
  const agent=sessionKey?work.agents.find(agent=>agent.key===sessionKey):null
  if(sessionKey){
    work={...work,agents:agent?[agent]:[]}
    const matches=(item:Signal)=>item.sessionKey===sessionKey
    items=items.filter(matches);recent=recent.filter(matches)
  }
  const question=items.find(item=>item.workspaceId===work.id)
  if(question)return {stage:'decision',kind:question.kind??'question',live:true}
  if(work.agents.some(agent=>agent.state==='working'))return {stage:'working',kind:'working',live:true}
  if(work.pr?.checks==='failure')return {stage:'review',kind:'checks-failed',live:true}
  if(work.pr?.state==='merged')return {stage:'result',kind:'merged',live:true}
  if(work.pr?.checks==='pending')return {stage:'review',kind:'checks-pending',live:true}
  if(work.pr?.state==='open')return {stage:'review',kind:work.pr.checks==='success'?'checks-passed':'pr-open',live:true}
  if(work.status==='completed')return {stage:'result',kind:'completed-status',live:false}
  if(work.status==='in-review')return {stage:'review',kind:'review-status',live:false}
  const receipt=recent.find(item=>item.workspaceId===work.id&&item.deliveryStatus)
  if(receipt?.deliveryStatus==='response-observed')return {stage:'result',kind:'response-observed',live:true}
  if(receipt?.deliveryStatus)return {stage:'waiting',kind:receipt.deliveryStatus,live:true}
  if(work.agents.some(agent=>agent.state==='blocked'||agent.state==='waiting'))return {stage:'waiting',kind:'waiting',live:true}
  if(agent?.state==='idle')return {stage:'waiting',kind:'session-idle',live:true}
  if(agent?.state==='done')return {stage:'result',kind:'session-ended',live:true}
  if(work.status==='in-progress'||work.status==='long-running')return {stage:'working',kind:'progress-status',live:false}
  return {stage:'waiting',kind:work.status==='on-hold'?'on-hold':'todo',live:false}
}

export type FlowGroup='mine'|'running'|'open'|'completed'
export type FlowEntry={work:WorkspaceView;agent:AgentView|null;observation:FlowObservation;group:FlowGroup}

/** 사용자 표시는 그대로 보존하며 의미나 긴급도를 추정하지 않는다. */
export function workTags(...names:string[]):string[]{
  const tags=new Set<string>()
  for(const name of names){
    let rest=name.trim(),match:RegExpExecArray|null
    while((match=/^\[([^\[\]\n]{1,60})\]\s*/.exec(rest))){tags.add(match[1]);rest=rest.slice(match[0].length)}
  }
  return [...tags]
}
export function contextExcerpt(text:string,limit=140):string{
  const paragraph=text.split(/\n\s*\n/).find(block=>block.trim()&&!/^#{1,6}[^\n]*$/.test(block.trim()))??text
  const value=paragraph.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*`]/g,'').replace(/^#{1,6}\s*/gm,'').replace(/\s+/g,' ').trim()
  return value.length>limit?`${value.slice(0,limit-1)}…`:value
}

/** 호스트가 보낸 에이전트 메일을 사용자의 요청으로 표시하지 않는다. */
export function sessionRequest(text:string):string{
  return /^─{4,} From:[^\n]*\((?:worker_done|status|question|handoff|reply|merge_ready|dispatch)\) ─{4,}/.test(text.trimStart())?'':text
}

/** Keep every session address, including siblings in the same workspace. */
export function flowEntries(workspaces:WorkspaceView[],items:Signal[],recent:Signal[]):FlowEntry[]{
  const workspaceItems=items.filter(item=>!item.sessionKey),workspaceRecent=recent.filter(item=>!item.sessionKey)
  const entries=workspaces.flatMap(work=>{
    const workspaceSignal=[...workspaceItems,...workspaceRecent].some(item=>item.workspaceId===work.id)
    const agents:(AgentView|null)[]=work.agents.length?[...work.agents,...(workspaceSignal?[null]:[])]:[null]
    return agents.map(agent=>{
      const observation=flowObservation(work,agent?items:workspaceItems,agent?recent:workspaceRecent,agent?.key)
      const group:FlowGroup=observation.stage==='decision'?'mine':observation.kind==='working'?'running':work.status==='completed'?'completed':'open'
      return {work,agent,observation,group}
    })
  })
  const rank=({group}:FlowEntry)=>['mine','running','open','completed'].indexOf(group)
  const queueIndex=({work,agent}:FlowEntry)=>items.findIndex(item=>item.workspaceId===work.id&&(item.sessionKey??null)===(agent?.key??null))
  return entries.sort((a,b)=>rank(a)-rank(b)||(rank(a)===0?queueIndex(a)-queueIndex(b):0)||a.work.name.localeCompare(b.work.name)||(a.agent?.title??'').localeCompare(b.agent?.title??'')||a.work.id.localeCompare(b.work.id)||(a.agent?.key??'').localeCompare(b.agent?.key??''))
}

export function flowWorks(workspaces:WorkspaceView[], items:Signal[], recent:Signal[]):WorkspaceView[] {
  const rank=(work:WorkspaceView)=>{
    const signal=flowObservation(work,items,recent)
    return signal.stage==='decision'?0:signal.kind==='working'?1:signal.stage==='review'?2:signal.stage==='result'?4:3
  }
  const queueIndex=(work:WorkspaceView)=>items.findIndex(item=>item.workspaceId===work.id)
  return [...workspaces].sort((a,b)=>rank(a)-rank(b)||(rank(a)===0?queueIndex(a)-queueIndex(b):0)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
}
