import type {InboxItem,InboxView} from '../inbox'
import type {Snapshot} from '../model'
import type {AttentionItem,AttentionView} from './focus'
import {openSheet} from './overlays'
import {markdown} from './chat'
import {t,tt} from './i18n'
import {agoFull,h,icon} from './ui'

export function createInbox(api:{call<T>(name:string,input?:unknown,quiet?:boolean):Promise<T>;snapshot:()=>Snapshot|null;select:(workspaceId:string,sessionKey:string|null)=>void;source:(item:AttentionItem)=>void}){
 let view:InboxView={items:[],unread:0},attention:AttentionItem[]=[],error='',loading=false,refreshAgain=false,body:HTMLElement|null=null,close=()=>{},busy=false
 const button=h('button',{class:'inbox-open pill-btn',type:'button',onClick:()=>open()},icon('bell'),t('알림')) as HTMLButtonElement
 const available=(id:string|null,key:string|null)=>{const work=id?api.snapshot()?.workspaces[id]:null;return !!work&&(!key||work.agents.some(a=>a.key===key))}
 function render(){
  const n=view.unread+attention.length
  button.replaceChildren(icon('bell'),h('span',null,t('알림')),h('span',{class:'inbox-count',hidden:!n&&!error,'aria-live':'polite'},error?'!':String(n)))
  button.classList.toggle('has-unread',!!n||!!error);button.setAttribute('aria-label',error?t('알림을 불러오지 못했습니다'):t('알림 {n}개',{n}))
  if(!body?.isConnected)return
  const scroll=body.scrollTop,expanded=new Set([...body.querySelectorAll<HTMLDetailsElement>('.inbox-item-body[open]')].map(node=>node.dataset.itemId)),readOpen=body.querySelector<HTMLDetailsElement>('.inbox-read')?.open??false
  body.replaceChildren()
  body.append(h('div',{class:'inbox-toolbar'},h('span',null,t('안 읽은 알림 {n}개',{n:view.unread})),h('button',{type:'button',class:'quiet inbox-mark-all',disabled:busy||!view.unread,onClick:()=>void markAll()},t('전체 읽음'))))
  if(error)body.append(h('p',{class:'inbox-error',role:'alert'},error),h('button',{type:'button',class:'quiet',onClick:()=>void refresh()},t('다시 시도')))
  if(attention.length)body.append(h('section',{class:'inbox-requests'},h('h3',null,t('확인이 필요한 요청')),...attention.map(item=>h('article',{class:'inbox-request'},h('strong',null,tt(item.title)),h('small',null,api.snapshot()?.workspaces[item.workspaceId]?.name??''),h('button',{type:'button',class:'quiet',disabled:!available(item.workspaceId,item.sessionKey),onClick:()=>{close();api.source(item)}},t('원문 보기'),icon('chevron'))))))
  const row=(item:InboxItem)=>h('article',{class:'inbox-item','data-inbox-id':item.id,'data-read':String(item.read)},
   h('div',{class:'inbox-item-top'},h('strong',null,tt(item.title)),h('time',null,agoFull(item.at))),
   h('small',null,item.workspaceId?api.snapshot()?.workspaces[item.workspaceId]?.name??t('현재 작업을 찾지 못했습니다'):''),
   h('p',{class:'inbox-preview'},item.body.replace(/[#*`]/g,'').replace(/\s+/g,' ').slice(0,180)),
   h('details',{class:'inbox-item-body','data-item-id':item.id,open:expanded.has(item.id)},h('summary',null,t('내용 보기')),markdown(item.body)),
   h('div',{class:'inbox-item-actions'},h('button',{type:'button',class:'quiet',disabled:busy||!available(item.workspaceId,item.sessionKey),onClick:async()=>{if(!item.read&&!await mark(item,true))return;close();api.select(item.workspaceId!,item.sessionKey)}},t('업무 이어가기'),icon('chevron')),
    h('button',{type:'button',class:'quiet inbox-mark',disabled:busy,onClick:()=>void mark(item,!item.read)},item.read?t('안 읽음으로'):t('읽음으로'))))
  const unread=view.items.filter(item=>!item.read),read=view.items.filter(item=>item.read)
  if(unread.length)body.append(...unread.map(row))
  if(!unread.length&&!attention.length&&!error)body.append(h('p',{class:'inbox-empty'},t('새 알림이 없어요')))
  if(read.length)body.append(h('details',{class:'inbox-read',open:readOpen},h('summary',null,t('읽은 알림 {n}개',{n:read.length})),...read.map(row)))
  body.scrollTop=scroll
 }
 async function mark(item:InboxItem,read:boolean){
  if(busy)return false
  busy=true;render()
  try{view=await api.call<InboxView>('pod.inbox.change',{id:item.id,read},true);error='';return true}
  catch{error=t('알림 상태를 저장하지 못했습니다');return false}
  finally{busy=false;render()}
 }
 async function markAll(){
  if(busy)return
  const ids=view.items.filter(item=>!item.read).map(item=>item.id)
  if(!ids.length)return
  busy=true;render()
  try{view=await api.call<InboxView>('pod.inbox.change',{ids,read:true},true);error=''}
  catch{error=t('알림 상태를 저장하지 못했습니다')}
  finally{busy=false;render()}
 }
 async function refresh(){
  if(loading){refreshAgain=true;return}
  loading=true
  try{const next=await api.call<InboxView&{error?:string|null}>('pod.inbox.view',{},true);if(!Array.isArray(next?.items))throw new Error('invalid inbox');view=next;error=next.error?tt(next.error):''}
  catch{error=t('알림을 불러오지 못했습니다')}
  finally{loading=false;render();if(refreshAgain){refreshAgain=false;void refresh()}}
 }
 function open(){body=h('div',{class:'inbox-list'});close=openSheet({title:t('알림'),className:'inbox-sheet',body:[body],submitLabel:t('닫기'),footerHint:false,onSubmit:()=>{}});render();void refresh()}
 return {button,refresh,receiveAttention:(value:AttentionView)=>{attention=value.items.filter(item=>api.snapshot()?.workspaces[item.workspaceId]?.status!=='completed');render()},update:render}
}
