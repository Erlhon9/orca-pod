import type { Snapshot } from './model'
import { AttentionRepository, type AttentionView } from './attention'
import { attentionSendItem } from './attention-routing'
import { relayTool, relayAccepted } from './relay'

/** 패널에서 고른 저장된 문장만 한 세션에 보낸다. 모델 도구에는 노출하지 않는다. */
export async function replyToDecision(deps:{attention:AttentionRepository;snapshot:()=>Promise<Snapshot>;cli:(args:string[])=>Promise<unknown>;post:(view:AttentionView)=>void},input:unknown) {
  const x=input as any
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!['id','option'].includes(k))||typeof x.id!=='string'||!Number.isInteger(x.option)||x.option<0||x.option>3)
    throw new Error('전달할 결재 선택지를 확인하세요')
  const snap=await deps.snapshot(),view=await deps.attention.view(snap),item=view.items.find(item=>item.id===x.id)
  if(!item?.decision||item.kind!=='decision'||!item.sessionKey||!item.decision.options[x.option])throw new Error('결재안이 바뀌었습니다. 최신 카드를 확인하세요')
  const text=item.decision.options[x.option].text
  let started=false,finished=false
  try {
    const receipt=await relayTool({snapshot:deps.snapshot,cli:deps.cli,
      beforeSend:async(key,current)=>{
        attentionSendItem(await deps.attention.view(current),current,key,item)
        deps.post(await deps.attention.recordDelivery(item.id,'sending',current,Date.now(),x.option));started=true
      },
      afterSend:async(_key,receipt,failed)=>{
        const current=await deps.snapshot().catch(()=>snap)
        const status=!failed&&relayAccepted(receipt)?'accepted':'uncertain'
        deps.post(await deps.attention.recordDelivery(item.id,status,current));finished=true
      }
    },'pod_send_session',{key:item.sessionKey,text})
    return {status:relayAccepted(receipt)?'accepted':'uncertain',view:await deps.attention.view(await deps.snapshot().catch(()=>snap))}
  } catch(error) {
    if(started&&!finished){
      try{deps.post(await deps.attention.recordDelivery(item.id,'uncertain',await deps.snapshot().catch(()=>snap)))}catch{}
    }
    throw error
  }
}
