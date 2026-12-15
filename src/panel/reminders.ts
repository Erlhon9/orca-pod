import type { ReminderItem, ReminderView } from '../reminders'
import { currentLang, t } from './i18n'
import { h, icon } from './ui'

export function reminderContent(view:ReminderView,options:{locked:boolean;select:(item:ReminderItem)=>void;change:(item:ReminderItem,action:'later'|'dismiss'|'restore'|'retry')=>void}):HTMLElement|null{
  if(!view.items.length&&!view.upcoming.length&&!view.dismissed.length)return null
  const planned=view.items.filter(item=>item.kind!=='resume'),resumable=view.items.filter(item=>item.kind==='resume')
  const time=(at:number)=>new Date(at).toLocaleString(currentLang()==='ko'?'ko-KR':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
  const notification=(item:ReminderItem)=>{
    const n=item.notification;if(!n||n.state==='cancelled')return null
    if(n.state==='scheduled')return view.notificationsEnabled?t('{time} 알림 예약',{time:time(n.at)}):t('알림 일시 중지 · {time}',{time:time(n.at)})
    if(n.state==='sending')return t('알림 전송 중')
    if(n.state==='delivered')return t('알림 전송됨')
    return n.state==='failed'?t('알림을 보내지 못함'):t('알림 전송 여부 확인 필요')
  }
  const row=(item:ReminderItem,future=false,dismissed=false)=>h('article',{class:'reminder-row','data-reminder-id':item.id},
    h('button',{class:'reminder-target',type:'button',disabled:options.locked||!item.available,onClick:()=>options.select(item)},
      h('strong',null,item.title),
      h('small',null,item.source),
      item.excerpt?h('p',null,h('span',{class:'reminder-excerpt-label'},item.kind==='next-step'?t('남겨둔 다음 할 일'):t('마지막 답변 발췌')),item.excerpt):null),
    h('div',{class:'reminder-meta'},h('span',null,notification(item)??(future?t('{time}에 다시 보기',{time:time(item.dueAt)}):item.kind==='saved'?t('남겨둔 리마인드'):time(item.sourceAt))),
      !item.available?h('span',null,t('원래 세션을 찾을 수 없음')):null,
      !dismissed&&item.notification&&['failed','uncertain'].includes(item.notification.state)?h('button',{class:'quiet',type:'button',disabled:options.locked||!view.notificationsEnabled,title:item.notification.state==='uncertain'?t('이미 도착한 알림이 다시 전송될 수 있습니다'):undefined,onClick:()=>options.change(item,'retry')},t('다시 알림')):null,
      h('button',{class:'quiet',type:'button',disabled:options.locked,onClick:()=>options.change(item,future||dismissed?'restore':'later')},dismissed?t('다시 보기'):future?t('지금 보기'):t('1시간 뒤 알림')),
      !dismissed?h('button',{class:'quiet',type:'button',disabled:options.locked,onClick:()=>options.change(item,'dismiss')},future?t('취소'):t('봤어요')):null))
  return h('section',{class:'focus-reminders','aria-label':t('이어갈 일')},
    planned.length||view.upcoming.length?h('div',{class:'reminders-heading'},icon('clock'),h('h2',null,t('이어갈 일'))):null,
    ...planned.slice(0,3).map(item=>row(item)),
    planned.length>3?h('details',{'data-reminder-disclosure':'more'},h('summary',null,t('나머지 {n}개',{n:planned.length-3})),...planned.slice(3).map(item=>row(item))):null,
    view.upcoming.length?h('details',{'data-reminder-disclosure':'upcoming'},h('summary',null,t('예약 {n}개',{n:view.upcoming.length})),...view.upcoming.map(item=>row(item,true))):null,
    resumable.length?h('details',{'data-reminder-disclosure':'resume'},h('summary',null,t('다시 이어갈 일 {n}개',{n:resumable.length})),...resumable.map(item=>row(item))):null,
    view.dismissed.length?h('details',{'data-reminder-disclosure':'seen'},h('summary',null,t('확인한 리마인드 {n}개',{n:view.dismissed.length})),...view.dismissed.map(item=>row(item,false,true))):null)
}
