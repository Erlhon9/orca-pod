import { assert,test } from 'orca/testing'
import { attentionSendItem,scopedAttention } from './attention-routing'
import type { AttentionItem,AttentionView } from './attention'
import type { Snapshot } from './model'

const item=(props:Partial<AttentionItem>={}):AttentionItem=>({id:'i',workspaceId:'w',sessionKey:'s',kind:'question',title:'Question',evidence:'Choose?',firstSeen:1,lastSeen:1,state:'active',resolvedAt:0,snoozedUntil:0,deliveryStatus:null,deliveryAt:0,...props})
const snapshot={workspaces:{w:{agents:[{key:'s'}]},other:{agents:[{key:'o'}]}}} as unknown as Snapshot
const queue=(i:AttentionItem):AttentionView=>({current:i,items:[i],recent:[],snoozed:0,coverage:'complete'})

test('선택한 판단은 다른 세션이나 사라진 질문으로 전달되지 않는다',()=>{
  const i=item(),view=queue(i)
  assert.equal(attentionSendItem(view,snapshot,'s',i)?.id,i.id)
  assert.throws(()=>attentionSendItem(view,snapshot,'o',i))
  assert.throws(()=>attentionSendItem({...view,items:[]},snapshot,'s',i))
  const checks=item({kind:'checks',sessionKey:null})
  assert.throws(()=>attentionSendItem(queue(checks),snapshot,'s',checks))
  assert.throws(()=>attentionSendItem(queue(checks),snapshot,'o',checks))
})

test('원래 승인과 불명확한 전달은 막되 끝난 옛 기록은 새 요청을 막지 않는다',()=>{
  for(const i of [item({kind:'approval'}),item({deliveryStatus:'sending'}),item({deliveryStatus:'accepted'}),item({deliveryStatus:'uncertain'})])
    assert.throws(()=>attentionSendItem(queue(i),snapshot,'s',i))
  const old=item({state:'resolved',deliveryStatus:'accepted'})
  assert.equal(attentionSendItem({current:null,items:[],recent:[old],snoozed:0,coverage:'complete'},snapshot,'s',null),null)
})

test('범위가 좁은 조회는 다른 작업의 근거를 노출하거나 전체 상태를 바꾸지 않는다',()=>{
  const first=item(),other=item({id:'o',workspaceId:'other',sessionKey:'o'}),view={...queue(first),items:[first,other],recent:[first],snoozed:3}
  const result=scopedAttention(view,{...snapshot,workspaces:{other:snapshot.workspaces.other}})
  assert.equal(result.current?.id,'o');assert.equal(result.items.length,1)
  assert.equal(result.recent.length,0);assert.equal(result.snoozed,null)
  assert.equal(view.items.length,2);assert.equal(view.current?.id,'i');assert.equal(view.snoozed,3)
})
