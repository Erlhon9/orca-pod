import assert from 'node:assert/strict'
import {test} from 'node:test'
import {focusTasks,statedNextStep} from './focus-tasks'
import type {WorkspaceView} from './model'
import {readWorkMemory} from './work-memory'
const work=(extra:Partial<WorkspaceView>={}):WorkspaceView=>({id:'w',name:'Work',status:'in-progress',lastActivityAt:1,agents:[],pr:null,...extra} as WorkspaceView)
test('질문 없는 idle·done 세션과 PR 머지 후 업무는 명시 완료 전까지 모두 후보로 유지한다',()=>{
 const w=work({pr:{state:'merged'} as any,agents:[{key:'a',state:'idle'},{key:'b',state:'done'}] as any})
 assert.deepEqual(focusTasks([w]).map(x=>x.agent?.key),['a','b'])
 assert.equal(focusTasks([{...w,status:'completed'}]).length,0)
 assert.equal(focusTasks([work({status:'on-hold'})])[0].reason,'hold')
})
test('명시한 다음 할 일과 검토할 답변을 실행 중인 세션보다 먼저 제안한다',()=>{
 const waiting=work({id:'next'}),running=work({id:'running',agents:[{key:'r',state:'working'}] as any}),reply=work({id:'reply',agents:[{key:'a',state:'idle',lastMessage:'기획을 준비했습니다'}] as any})
 const list=focusTasks([running,reply,waiting],id=>id==='next'?readWorkMemory({nextStep:'화면 배치를 검토하기'}):undefined)
 assert.deepEqual(list.map(x=>x.work.id),['next','reply','running']);assert.equal(list[0].nextStep,'화면 배치를 검토하기')
})
test('다음 행동은 명시된 문장만 인용하며 형제 세션에 작업 메모를 복제하지 않는다',()=>{
 assert.equal(statedNextStep('배포 완료.\n\n다음 작업: 고객 안내 문구를 검토해 주세요.'),'고객 안내 문구를 검토해 주세요.')
 assert.equal(statedNextStep('테스트가 통과했습니다.'),'')
 const tasks=focusTasks([work({agents:[{key:'a'},{key:'b'}] as any})],()=>readWorkMemory({nextStep:'A의 작업'}))
 assert.ok(tasks.every(t=>!t.nextStep))
})
