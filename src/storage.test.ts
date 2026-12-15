import { assert, test } from 'orca/testing'
import { packedStorage } from './storage'

test('256KB를 넘는 관제 기록을 무손실 저장하고 기존 일반 JSON도 읽는다',async()=>{
  const data=new Map<string,any>(),raw={get:async(key:string)=>data.get(key),set:async(key:string,value:any)=>{if(Buffer.byteLength(JSON.stringify(value))>262144)throw new Error('value exceeds 262144 bytes');data.set(key,structuredClone(value))}}
  const storage=packedStorage(raw),turns=Array.from({length:80},(_,i)=>({id:String(i),text:'과거 작업 근거와 다음 판단 '.repeat(1000)}))
  data.set('pod.control-turns.v1',[{id:'legacy'}])
  assert.deepEqual(await storage.get('pod.control-turns.v1'),[{id:'legacy'}])
  await storage.set('pod.control-turns.v1',turns)
  assert.deepEqual(await storage.get('pod.control-turns.v1'),turns)
  assert.ok(Buffer.byteLength(JSON.stringify(data.get('pod.control-turns.v1')))<262144)
  await storage.set('pod.attention.v1',{items:turns})
  assert.deepEqual(await storage.get('pod.attention.v1'),{items:turns})
  assert.equal(data.get('pod.attention.v1').format,'pod.gzip-json.v1')
  const memo={note:'사람이 작성한 메모 '.repeat(3000)}
  await storage.set('pod.work-journal.v1',memo)
  assert.deepEqual(data.get('pod.work-journal.v1'),memo)
})

test('손상된 압축 기록은 빈 값으로 덮어쓰지 않으며 저장 한도 오류를 구분한다',async()=>{
  let writes=0
  const storage=packedStorage({get:async()=>({format:'pod.gzip-json.v1',data:'broken'}),set:async()=>{writes++;throw new Error('storage exceeds the 1024-key limit')}})
  let error='';try{await storage.get('control-session')}catch(e){error=(e as Error).message}
  assert.equal(error,'저장된 Pod 기록의 압축을 풀지 못했습니다');assert.equal(writes,0)
  try{await storage.set('control-session',{})}catch(e){error=(e as Error).message}
  assert.equal(error,'Pod 저장 항목 한도에 도달했습니다')
})
