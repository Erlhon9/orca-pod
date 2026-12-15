import type {ChatItem} from './transcript'
import type {ControlTurn} from './control-turns'
import type {WatchNote} from './control-watch'

export interface ControlRecord {id:string;at:number;kind:'message'|'briefing'|'topics';label:string;prompt:string;answer:string;items:ChatItem[]}
export function controlRecords(items:ChatItem[],turns:ControlTurn[],notes:WatchNote[]):ControlRecord[]{
  const records:ControlRecord[]=turns.filter(turn=>turn.kind!=='watch').map(turn=>{
    const attached=items.filter(item=>item.requestId===turn.id)
    return {id:turn.id,at:turn.endedAt??turn.startedAt,kind:turn.kind==='briefing'?'briefing':turn.kind==='topics'?'topics':'message',label:turn.label,prompt:turn.displayText,answer:turn.answer||attached.flatMap(item=>item.k==='text'?[item.text]:[]).join('\n\n'),items:attached}
  })
  const ids=new Set(turns.map(turn=>turn.id));let group:ChatItem[]=[]
  const flush=()=>{if(!group.length)return;const last=group.at(-1)!,user=group.find(item=>item.k==='user'),texts=group.filter(item=>item.k==='text');records.push({id:group[0].requestId??`legacy:${group[0].at}`,at:last.at,kind:'message',label:'',prompt:user&&user.k==='user'?user.text:'',answer:texts.map(item=>item.k==='text'?item.text:'').join('\n\n'),items:group});group=[]}
  for(const item of items){
    if(item.controlKind==='watch'||item.requestId&&ids.has(item.requestId))continue
    if(item.k==='user'||group.length&&item.requestId!==group[0].requestId)flush()
    group.push(item)
  }
  flush()
  // 제목이 같아도 내용이 다르면 남긴다. 같은 범위·본문만 최신 한 건으로 접는다.
  const seen=new Set<string>()
  for(const note of [...notes].sort((a,b)=>b.at-a.at)){
    const key=JSON.stringify([note.scopeKey,note.answer.trim()]);if(seen.has(key))continue;seen.add(key)
    records.push({id:`watch:${note.id}`,at:note.at,kind:'briefing',label:note.label,prompt:'',answer:note.answer,items:[]})
  }
  return records.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id))
}
export function recentControlRecord(records:ControlRecord[],now=Date.now()):ControlRecord|null{
  return records.find(record=>record.kind==='message'&&record.at<=now&&now-record.at<=86400_000&&!!record.prompt)??null
}
