import { gzipSync, gunzipSync } from 'node:zlib'

export interface PodStorage {
  get(key:string):Promise<any>
  set(key:string,value:any):Promise<unknown>
  keys?():Promise<string[]>
  delete?(key:string):Promise<unknown>
}
const owned=(key:string)=>key==='control-session'||key.startsWith('control-session-')||key==='control-handoff'||key==='pod.control-turns.v1'||key==='pod.control-watch.v1'||key.startsWith('pod.briefing.v1.')||key==='pod.attention.v1'||key==='pod.inbox.v1'||key==='pod.session-messages.v1'||key==='pod.progress.v1'||key.startsWith('pod.progress.v1.page.')
const marker='pod.gzip-json.v1'
/** 패널이 직접 쓰는 설정·작업 메모는 그대로 두고, 워커 전용 기록만 무손실 압축한다. */
export function packedStorage(storage:PodStorage):PodStorage {
  return {
    ...storage,
    keys:storage.keys?()=>storage.keys!():undefined,
    delete:storage.delete?(key)=>storage.delete!(key):undefined,
    async get(key) {
      const value=await storage.get(key)
      if(!owned(key)||value?.format!==marker)return value
      try {
        if(typeof value.data!=='string')throw new Error('invalid data')
        return JSON.parse(gunzipSync(Buffer.from(value.data,'base64'),{maxOutputLength:16*1024*1024}).toString('utf8'))
      } catch {throw new Error('저장된 Pod 기록의 압축을 풀지 못했습니다')}
    },
    async set(key,value) {
      let encoded=value
      if(owned(key)) {
        const json=JSON.stringify(value)
        if(json!==undefined&&Buffer.byteLength(json)>32*1024) {
          const packed={format:marker,data:gzipSync(json).toString('base64')}
          if(Buffer.byteLength(JSON.stringify(packed))<Buffer.byteLength(json))encoded=packed
        }
      }
      try {return await storage.set(key,encoded)}
      catch(error) {
        const message=String((error as Error).message)
        if(/storage exceeds.*key limit/.test(message))throw new Error('Pod 저장 항목 한도에 도달했습니다')
        if(/storage exceeds.*bytes/.test(message))throw new Error('Pod 저장 공간이 가득 찼습니다')
        if(/value exceeds.*bytes/.test(message))throw new Error('Pod 기록 한 건이 저장 한도를 초과했습니다')
        throw error
      }
    }
  }
}
