import { isAbsolute, resolve } from 'node:path'
import type { Snapshot } from './model'

interface HistorySearchDeps {
  cli(args:string[]):Promise<unknown>
  active?():boolean
  workspaceIds?:readonly string[]
}
export function historySearchInput(value:unknown):{query:string;workspaceId?:string} {
  const input=value as any
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['query','workspaceId'].includes(key))||typeof input.query!=='string'||!input.query.trim()||input.query.length>500||input.workspaceId!==undefined&&(typeof input.workspaceId!=='string'||!input.workspaceId||input.workspaceId.length>2000))
    throw new Error('검색어와 작업 대상을 확인하세요')
  return {query:input.query.trim(),...(input.workspaceId!==undefined?{workspaceId:input.workspaceId}:{})}
}

/** 대화 검색은 읽기 전용이다. 검색 결과의 provider ID를 전송 주소로 사용하지 않는다. */
export async function searchHistory(deps:HistorySearchDeps,snapshot:Snapshot,input:ReturnType<typeof historySearchInput>) {
  const active=()=>{if(deps.active&&!deps.active())throw new Error('관제가 종료됨')}
  const ids=input.workspaceId?[input.workspaceId]:deps.workspaceIds
  if(input.workspaceId&&deps.workspaceIds&&!deps.workspaceIds.includes(input.workspaceId))throw new Error('선택한 작업 범위 안에서 검색하세요')
  if(ids?.length===0)throw new Error('검색할 작업을 선택하세요')
  const paths=ids?.map(id=>{
    const workspace=snapshot.workspaces[id]
    if(!workspace||!isAbsolute(workspace.path))throw new Error('검색할 작업을 찾지 못했습니다')
    return resolve(workspace.path)
  })
  if(paths&&paths.length>8)throw new Error('검색할 작업은 8개까지 선택하세요')
  active()
  let index:any
  try {const raw:any=await deps.cli(['search','--index-status']);index=raw?.result??raw}
  catch {active();return {available:false,reason:'unavailable',matches:[]}}
  active()
  if(index?.enabled!==true||typeof index.phase!=='string')return {available:false,reason:index?.enabled===false?'disabled':'not-ready',matches:[]}
  const args=['search',`--query=${input.query}`,'--scope','conversation','--limit','8','--sort','relevance']
  for(const path of [...new Set(paths)])args.push(`--path=${path}`)
  let result:any
  try {const raw:any=await deps.cli(args);result=raw?.result??raw}
  catch {active();return {available:false,reason:'unavailable',matches:[]}}
  active()
  if(result?.kind!=='results'||!Array.isArray(result.hits))return {available:false,reason:result?.kind==='unavailable'&&['disabled','not-ready','no-service','scope-unknown','unsupported-agent'].includes(result.reason)?result.reason:'unrecognized-response',matches:[]}
  const cap=(value:unknown,max:number)=>typeof value==='string'?value.slice(0,max):''
  const time=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:typeof value==='string'?value.slice(0,64):null
  let omitted=false
  const matches=result.hits.slice(0,8).flatMap((hit:any)=>{
    if(!hit||typeof hit!=='object'||Array.isArray(hit)||paths&&(typeof hit.cwd!=='string'||!isAbsolute(hit.cwd)||!paths.includes(resolve(hit.cwd)))){omitted=true;return []}
    const evidence=hit.evidence&&typeof hit.evidence.snippet==='string'?{role:cap(hit.evidence.role,30),text:cap(hit.evidence.snippet,1600),at:time(hit.evidence.timestamp)}:null
    if(hit.evidence?.snippet?.length>1600)omitted=true
    return [{title:cap(hit.title,300),agent:cap(hit.agent,80),at:time(hit.updatedAt),source:['present','missing','unverifiable'].includes(hit.source?.presence)?hit.source.presence:'unverifiable',evidence}]
  })
  return {available:true,host:'pod-host',indexPhase:cap(index.phase,50),scope:paths?'selected':'all',matches,hasMore:result.page?.hasMore===true,
    partial:index.phase!=='current'||omitted||result.hits.length>8||!result.truncated||typeof result.page?.hasMore!=='boolean'||result.truncated?.candidates===true||Number(result.truncated?.snippets)>0||result.truncated?.query===true||result.truncated?.freshness===true}
}
