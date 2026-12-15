import type { AttentionItem, AttentionView } from './attention'
import type { Snapshot } from './model'

/** 선택한 근거와 전달 대상이 같은지 최신 목록에서 다시 확인한다. */
export function attentionSendItem(view:AttentionView,snap:Snapshot,key:string,pinned:AttentionItem|null):AttentionItem|null {
  const item=pinned?view.items.find(item=>item.id===pinned.id):[...view.items,...view.recent].find(item=>item.state==='active'&&item.sessionKey===key)
  if(pinned&&item&&!item.sessionKey)throw new Error('이 판단에는 지시할 세션이 정해져 있지 않습니다. 원문에서 세션을 선택하세요')
  if(pinned&&(!item||item.sessionKey!==key||!snap.workspaces[item.workspaceId]?.agents.some(a=>a.key===key)))
    throw new Error('판단 대상이 바뀌었습니다. 최신 항목을 확인하세요')
  if(item?.kind==='approval')throw new Error('이 요청은 원래 세션에서 승인을 확인하세요')
  if(item&&['accepted','uncertain','sending'].includes(item.deliveryStatus??''))
    throw new Error('이 항목의 전달 결과를 먼저 확인하세요')
  return item??null
}

/** 범위가 좁은 브리핑을 읽어도 전체 목록의 관측 상태는 바꾸지 않는다. */
export function scopedAttention(view:AttentionView,snap:Snapshot):Omit<AttentionView,'snoozed'> & {snoozed:null} {
  const includes=(item:AttentionItem)=>!!snap.workspaces[item.workspaceId]
  const items=view.items.filter(includes)
  return {...view,items,current:view.current&&includes(view.current)?view.current:items[0]??null,recent:view.recent.filter(includes),snoozed:null,coverage:'bounded'}
}
