import type { AgentView, WorkspaceView } from './model'
import type { WorkMemory } from './work-memory'
import type { WorkPriority } from './work-priority'
import { contextExcerpt } from './focus-flow'

export type TaskReason='permission'|'question'|'next'|'checks'|'review'|'reply'|'continue'|'working'|'hold'
export interface FocusTask {work:WorkspaceView;agent:AgentView|null;reason:TaskReason;nextStep:string;rank:number;key:string}
export const taskKey=(workspaceId:string,sessionKey:string|null)=>JSON.stringify([workspaceId,sessionKey])

/** 답변에 명시된 다음 할 일만 인용한다. PR 통과·세션 종료를 업무 완료로 추정하지 않는다. */
export function statedNextStep(reply:string):string {
  const lines=reply.split('\n').map(line=>line.trim()).filter(Boolean)
  const index=lines.findIndex(line=>/^(?:#{1,6}\s*|[-*]\s*)?(?:\*\*)?(?:다음(?:\s*(?:단계|작업|할 일|진행))?|남은\s*(?:일|작업)|이어서|Next(?:\s+steps?)?)\s*[:：]/i.test(line))
  if(index<0)return ''
  const text=lines[index].replace(/^(?:#{1,6}\s*|[-*]\s*)?(?:\*\*)?[^:：]+[:：]\s*(?:\*\*)?/,'')||lines[index+1]||''
  return contextExcerpt(text,280)
}

/** 완료 처리는 작업의 명시 상태 하나로만 판단한다. 멈춘 세션도 계속 이어갈 작업이다. */
export function focusTasks(workspaces:WorkspaceView[],memory:(id:string)=>WorkMemory|undefined=()=>undefined,priority:(w:WorkspaceView)=>WorkPriority|null=()=>null):FocusTask[] {
  const tasks=workspaces.filter(w=>w.status!=='completed').flatMap(work=>{
    const saved=memory(work.id),manual=priority(work)
    return (work.agents.length?work.agents:[null]).map(agent=>{
      const nextStep=(work.agents.length<=1?saved?.nextStep:'')||statedNextStep(agent?.lastMessage??'')
      const reason:TaskReason=work.status==='on-hold'?'hold':agent?.state==='blocked'?'permission':agent?.state==='waiting'&&agent.tool?.name==='AskUserQuestion'?'question':agent?.state==='working'?'working':nextStep?'next':work.pr?.checks==='failure'?'checks':work.status==='in-review'||work.pr?.state==='open'?'review':agent?.lastMessage?.trim()?'reply':'continue'
      const rank=['permission','question','next','checks','review','reply','continue','working','hold'].indexOf(reason)+(manual?.source==='manual'?(manual.level==='P0'?-30:manual.level==='P1'?-15:0):0)
      return {work,agent,reason,nextStep,rank,key:taskKey(work.id,agent?.key??null)}
    })
  })
  return tasks.sort((a,b)=>a.rank-b.rank||Number(b.work.unread)-Number(a.work.unread)||(b.agent?.updatedAt??b.work.lastActivityAt)-(a.agent?.updatedAt??a.work.lastActivityAt)||a.key.localeCompare(b.key))
}
