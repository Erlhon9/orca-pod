import type { FocusTask } from '../focus-tasks'
import { moveRaceTask, type RacePlan } from '../task-race'
import { h } from './ui'
import { t } from './i18n'
export function taskRace(tasks:FocusTask[],plan:RacePlan,selected:string|null,locked:boolean,select:(task:FocusTask)=>void,change:(plan:RacePlan)=>void):HTMLElement {
 const active=tasks.find(task=>task.key===selected)
 const scene=active?.reason==='working'?'city':active?.reason==='review'||active?.reason==='checks'?'night':'meadow'
 const known=tasks.reduce((sum,task)=>sum+(plan.minutes[task.key]??0),0),unknown=tasks.filter(task=>!plan.minutes[task.key]).length
 const max=Math.max(1,...tasks.map(task=>plan.minutes[task.key]??0))
 const root=h('section',{class:'task-race','aria-label':t('작업 레이스')},
 h('div',{class:'race-heading'},h('strong',null,t('작업 레이스')),h('small',null,t('예상 {n}분 · 미정 {u}개',{n:known,u:unknown}))),
 h('div',{class:`race-scene race-${scene}`,'aria-hidden':'true'},h('span',{class:'race-cloud'},'☁'),h('span',{class:'race-car'},'🚙'),h('span',{class:'race-road'})),
 h('small',null,active?t('선택한 업무: {name}',{name:active.agent?.title||active.work.name}):t('업무를 선택하세요')))
 tasks.forEach((task,index)=>{
 const minutes=plan.minutes[task.key]
 const input=h('input',{type:'number',min:1,max:1440,step:1,value:minutes??'',placeholder:t('미정'),'aria-label':t('{name} 예상 시간(분)',{name:task.agent?.title||task.work.name}),disabled:locked}) as HTMLInputElement
 input.addEventListener('change',()=>{if(!input.checkValidity())return;const next={...plan.minutes};if(input.value==='')delete next[task.key];else next[task.key]=Number(input.value);change({...plan,minutes:next})})
 root.append(h('div',{class:'race-row','data-race-key':task.key},
 h('button',{type:'button',class:'race-task','aria-pressed':String(selected===task.key),disabled:locked,onClick:()=>select(task)},h('span',{class:'race-fill',style:{width:minutes?`${minutes/max*100}%`:'0%'}}),h('span',{class:'race-name'},`${index+1}. ${task.agent?.title||task.work.name}`)),
 input,h('span',null,t('분')),
 h('button',{type:'button',class:'quiet','aria-label':t('앞으로 이동'),disabled:locked||index===0,onClick:()=>change(moveRaceTask(tasks,plan,task.key,-1))},'↑'),
 h('button',{type:'button',class:'quiet','aria-label':t('뒤로 이동'),disabled:locked||index===tasks.length-1,onClick:()=>change(moveRaceTask(tasks,plan,task.key,1))},'↓')))
 })
 root.append(h('button',{type:'button',class:'quiet',disabled:locked||!plan.order.length,onClick:()=>change({...plan,order:[]})},t('추천 순서로 복원')))
 return root
}
