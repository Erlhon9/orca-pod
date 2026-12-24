import type { WorkspaceView } from '../model'
import { contextExcerpt, sessionRequest, workTags, flowObservation, flowEntries, type FlowObservation, type FlowEntry, type FlowGroup } from '../focus-flow'
import { targetKey, type ControlTarget } from './control-targets'
import { t } from './i18n'
import { agoFull, avatar, h, icon } from './ui'
import type { DecisionProposal } from '../decision-proposal'

export type AttentionItem = { id:string; workspaceId:string; sessionKey:string|null; kind:string; title:string; evidence?:string; firstSeen?:number; deliveryStatus?:string; state?:string; snoozedUntil?:number|null; decision?:DecisionProposal; signedOption?:number }
export type AttentionView = { current:AttentionItem|null; items:AttentionItem[]; snoozed:number; recent:AttentionItem[]; coverage?:'complete'|'bounded' }
export type AttentionAction = 'next'|'snooze'|'dismiss'|'restore'

function flowLabel(signal:FlowObservation):string {
  const labels:Record<string,string>={working:t('작업 중'),question:t('답변 대기'),approval:t('승인 대기'),checks:t('PR 검사 실패'),
    'response-observed':t('새 응답 관측'),accepted:t('전달 접수'),sending:t('전달 중'),uncertain:t('전달 결과 불명확'),
    'checks-failed':t('PR 검사 실패'),'checks-pending':t('PR 검사 중'),'checks-passed':t('PR 검사 통과'),merged:t('PR 머지됨'),'pr-open':t('열린 PR'),
    waiting:t('세션 대기'),'session-idle':t('다음 지시 대기'),'session-ended':t('응답 종료'),'completed-status':t('완료로 설정됨'),'review-status':t('검토로 설정됨'),'progress-status':t('진행으로 설정됨'),'on-hold':t('보류'),todo:t('대기')}
  return labels[signal.kind]??t('대기')
}
export function workFlow(workspaces:WorkspaceView[],totalSessions:number,attention:AttentionView,selected:ControlTarget|null,locked:boolean,select:(target:ControlTarget)=>void,clear:()=>void,settings:()=>void,detail:HTMLElement):HTMLElement {
  const ordered=flowEntries(workspaces,attention.items,attention.recent)
  const sessions=ordered.filter(entry=>entry.agent).length
  const matches=(entry:FlowEntry)=>!!selected&&targetKey({workspaceId:entry.work.id,sessionKey:entry.agent?.key??null})===targetKey(selected)
  const row=(entry:FlowEntry)=>{
    const {work,agent,observation,group}=entry
    const target={workspaceId:work.id,sessionKey:agent?.key??null}
    const chosen=matches(entry),tags=workTags(work.name,agent?.title??'')
    const title=agent?.title??work.name,cleanTitle=title.replace(/^(?:\[[^\[\]\n]{1,60}\]\s*)+/,'')||title
    const reply=agent?.lastMessage&&!/^(Viewed image|Image displayed)\.?$/i.test(agent.lastMessage.trim())?agent.lastMessage:''
    const prompt=sessionRequest(agent?.prompt??''),stamp=agent?.updatedAt??work.lastActivityAt
    const button=h('button',{type:'button',class:'flow-work','data-game-workspace':work.id,'data-game-session':agent?.key??'',disabled:locked,tabindex:chosen?'0':'-1','data-flow-workspace':work.id,'data-flow-session':agent?.key??'','data-group':group,'data-observation':observation.kind,'aria-pressed':String(chosen),'aria-expanded':String(chosen),onClick:()=>select(target)},
      h('span',{class:'flow-work-name'},
        h('span',{class:'flow-session-title'},agent?avatar(agent,'sm'):icon('folder'),h('strong',null,cleanTitle),h('time',{title:stamp?new Date(stamp).toLocaleString():undefined},stamp?agoFull(stamp):'')),
        h('span',{class:'flow-session-context'},h('span',null,`${work.repo} / ${work.name}`),h('small',null,flowLabel(observation))),
        tags.length?h('span',{class:'flow-tags'},...tags.map(tag=>h('span',null,tag))):null),
      prompt||reply?h('span',{class:'flow-exchange'},prompt?h('span',{class:'flow-request'},h('small',null,t('요청')),contextExcerpt(prompt)):null,prompt&&reply?h('span',{class:'flow-arrow','aria-hidden':'true'},'→'):null,reply?h('span',{class:'flow-reply'},h('small',null,t('답변')),contextExcerpt(reply)):null):null)
    return h('div',{class:'flow-entry'},button)
  }
  const group=(key:FlowGroup,label:string)=>{
    const entries=ordered.filter(entry=>entry.group===key);if(!entries.length)return null
    const heading=h(key==='completed'?'summary':'h3',{class:'flow-group-title'},label,h('span',null,String(entries.length)))
    if(key==='completed')return h('details',{class:'flow-completed','data-disclosure':'completed',open:entries.some(matches)},heading,...entries.map(row))
    // 가지마다 현재 작업 몇 개를 먼저 보여주되 선택한 세션과 나머지 주소를 모두 보존한다.
    const candidates=key==='open'?[...entries].sort((a,b)=>Number(!!b.agent)-Number(!!a.agent)||(b.agent?.updatedAt??b.work.lastActivityAt)-(a.agent?.updatedAt??a.work.lastActivityAt)):entries
    const featured=candidates.slice(0,key==='running'?4:3)
    const chosen=entries.find(matches);if(chosen&&!featured.includes(chosen))featured.push(chosen)
    const rest=entries.filter(entry=>!featured.includes(entry))
    return h('section',{class:'flow-group','data-flow-group':key},heading,
      h('div',{class:'flow-group-nodes'},...featured.map(row),rest.length?h('details',{class:'flow-more','data-disclosure':`more:${key}`},h('summary',null,t('나머지 {n}개',{n:rest.length})),...rest.map(row)):null))
  }
  const running=group('running',t('맡겨둔 일'))
  const rest=ordered.filter(entry=>entry.group!=='running')
  const archive=rest.length?h('details',{class:'focus-all-work','data-disclosure':'all-work'},
    h('summary',null,icon('folder'),t('전체 업무'),h('span',null,String(ordered.length))),
    group('mine',t('내 확인')),group('open',t('열린 작업')),group('completed',t('완료한 작업'))):null
  const diagram=h('div',{class:'focus-network decision-desk work-desk',role:'group','aria-label':t('이어갈 업무와 맡긴 일')},
    h('section',{class:'work-current'},detail),
    h('aside',{class:'flow-branches'},running??h('div',{class:'flow-quiet'},icon('activity'),t('지금 실행 중인 세션 없음')),archive))
  const list=h('div',{class:'flow-list','aria-label':t('세션 목록')},diagram,!ordered.length?h('p',{class:'flow-empty'},t('표시할 작업 없음')):null)
  const visible=()=>[...list.querySelectorAll<HTMLButtonElement>('.flow-work')].filter(button=>!button.closest('details:not([open])'))
  const rove=(button:HTMLButtonElement|undefined)=>{for(const row of list.querySelectorAll<HTMLButtonElement>('.flow-work'))row.tabIndex=row===button?0:-1}
  rove(visible().find(button=>button.getAttribute('aria-pressed')==='true')??visible()[0])
  list.addEventListener('toggle',()=>rove(visible().find(button=>button.getAttribute('aria-pressed')==='true')??visible()[0]),true)
  list.addEventListener('focusin',event=>{const button=(event.target as HTMLElement).closest<HTMLButtonElement>('.flow-work');if(button)rove(button)})
  list.addEventListener('keydown',event=>{
    const rows=visible(),button=(event.target as HTMLElement).closest<HTMLButtonElement>('.flow-work');if(!button)return
    if(event.key==='Escape'){event.preventDefault();clear();return}
    const index=rows.indexOf(button),next=event.key==='ArrowDown'?Math.min(rows.length-1,index+1):event.key==='ArrowUp'?Math.max(0,index-1):event.key==='Home'?0:event.key==='End'?rows.length-1:-1
    if(next>=0){event.preventDefault();rove(rows[next]);rows[next]?.focus()}
  })
  return h('section',{class:'focus-map','aria-label':t('작업 목록')},
    h('div',{class:'focus-map-heading'},h('span',null,t('{n}개 세션 · {works}개 작업',{n:sessions,works:workspaces.length}))),
    sessions<totalSessions?h('button',{type:'button',class:'flow-scope-summary quiet',onClick:settings},t('전체 {total}개 중 {shown}개 표시 · 범위 설정',{total:totalSessions,shown:sessions})):null,
    list)
}
