import type { Snapshot, WorkspaceView } from '../model'
import { taskKey, type FocusTask } from '../focus-tasks'
import { sessionRequest, workTags } from '../focus-flow'
import { workFlow, type AttentionItem, type AttentionView } from './focus'
import { type ControlTarget } from './control-targets'
import { markdown } from './chat'
import { t } from './i18n'
import { agoFull, avatar, clip, h, icon } from './ui'

export function workFocus(options:{snapshot:Snapshot|null;workspaces:WorkspaceView[];tasks:FocusTask[];attention:AttentionView;selected:ControlTarget|null;locked:boolean;
 select:(target:ControlTarget)=>void;next:()=>void;compose:()=>void;reorganize:()=>void;settings:()=>void;source:(item:AttentionItem)=>void}):HTMLElement[]{
 const {snapshot,workspaces,tasks,attention,selected,locked}=options
 const selectedKey=selected?taskKey(selected.workspaceId,selected.sessionKey):null
 const task=tasks.find(task=>task.key===selectedKey)
 const work=selected?snapshot?.workspaces[selected.workspaceId]:null,agent=work?.agents.find(a=>a.key===selected?.sessionKey)
 const missing=!!selected&&(!work||!!selected.sessionKey&&!agent)
 const detail=h('div',{class:'focus-detail'})
 const labels={permission:t('세션에서 권한 요청 확인하기'),question:t('세션의 질문을 확인하고 이어가기'),next:t('남겨둔 다음 작업 이어가기'),checks:t('검사 실패 내용을 확인하고 수정 방향 정하기'),review:t('진행한 결과를 검토하고 다음 작업 정하기'),reply:t('최근 답변을 확인하고 다음 작업 이어가기'),continue:t('기획이나 요청을 적어 이 업무 이어가기'),working:t('진행 상황을 보거나 추가할 내용 적기'),hold:t('보류한 내용을 확인하고 재개 방향 정하기')}
 if(selected){
  const title=agent?.title||work?.name||t('선택한 대상을 찾을 수 없어요. 다시 선택해 주세요.')
  const currentSignal=attention.items.find(item=>item.workspaceId===selected.workspaceId&&item.sessionKey===selected.sessionKey)
  const source=()=>options.source({id:'',workspaceId:selected.workspaceId,sessionKey:selected.sessionKey,kind:'work',title})
  const body=agent?.lastMessage||work?.comment||'',prompt=sessionRequest(agent?.prompt??'')
  detail.append(h('article',{class:'focus-task-card','data-selected-workspace':selected.workspaceId,'data-selected-session':selected.sessionKey??''},
   h('div',{class:'task-heading'},h('span',null,t('이어서 할 일')),h('span',null,t('열린 업무 {n}개',{n:tasks.length}))),
   h('div',{class:'focus-source'},agent?avatar(agent,'sm'):icon('folder'),h('span',null,work?`${work.repo} / ${work.name}`:'')),
   h('h2',{class:'focus-question'},missing?t('선택한 대상을 찾을 수 없어요. 다시 선택해 주세요.'):title.replace(/^(?:\[[^\[\]\n]{1,60}\]\s*)+/,'')),
   workTags(work?.name??'',agent?.title??'').length?h('div',{class:'flow-tags'},...workTags(work?.name??'',agent?.title??'').map(tag=>h('span',null,tag))):null,
   task?h('div',{class:'task-next-step'},h('small',null,t('이어갈 제안')),h('p',null,task.nextStep||labels[task.reason])):null,
   prompt?h('p',{class:'task-request'},h('small',null,t('최근 요청')),clip(prompt,220)):null,
   body?h('section',{class:'task-latest'},h('div',{class:'task-latest-heading'},h('small',null,t('최근 답변')),h('time',null,agoFull(agent?.updatedAt??work?.lastActivityAt??0))),markdown(body.length>520?body.slice(0,519)+'…':body)):null,
   currentSignal&&(currentSignal.kind==='approval'||currentSignal.kind==='question')?h('button',{class:'task-native quiet',type:'button',onClick:source},icon('external'),currentSignal.kind==='approval'?t('세션에서 승인'):t('세션에서 답변')):null,
   h('div',{class:'task-actions'},h('button',{class:'btn task-compose',type:'button',disabled:locked||missing||work?.status==='completed',onClick:options.compose},icon('edit'),t('이 세션에 쓰기')),
    h('button',{class:'quiet',type:'button',disabled:!work,onClick:source},icon('book'),t('원문 보기')),
    h('span',{class:'spacer'}),h('button',{class:'quiet task-next',type:'button',disabled:locked||tasks.length<2,onClick:options.next},t('다음 업무'),icon('chevron')))))
 }else detail.append(h('div',{class:'work-empty'},h('h2',null,snapshot?t('열린 업무가 없어요'):t('세션을 불러오는 중')),snapshot?h('button',{class:'quiet',type:'button',onClick:options.reorganize},t('업무 재정비'),icon('chevron')):null))
 const index=tasks.findIndex(task=>task.key===selectedKey),following=index>=0?[...tasks.slice(index+1),...tasks.slice(0,index)]:tasks
 if(following.length)detail.append(h('section',{class:'task-up-next'},h('h3',null,t('다음에 이어갈 업무')),...following.slice(0,3).map(task=>h('button',{class:'task-preview',type:'button',disabled:locked,onClick:()=>options.select({workspaceId:task.work.id,sessionKey:task.agent?.key??null})},
  task.agent?avatar(task.agent,'sm'):icon('folder'),h('span',{class:'task-preview-text'},h('strong',null,task.agent?.title||task.work.name),h('small',null,task.nextStep||labels[task.reason])),icon('chevron')))))
 const total=Object.values(snapshot?.workspaces??{}).reduce((n,w)=>n+w.agents.length,0)
 return [workFlow(workspaces,total,attention,selected,locked,options.select,options.compose,options.settings,detail)]
}
