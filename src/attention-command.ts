/** 정확히 일치하는 짧은 목록 조작만 바로 실행한다. 자유문은 관제로 전달한다. */
export function attentionCommand(text:string):{action:'next'|'dismiss'|'snooze';minutes?:number}|null {
  const value=text.trim().toLowerCase().replace(/[.!。]+$/,'').trim()
  if(/^(다음|다음 거|다음꺼|next|skip)$/.test(value))return {action:'next'}
  if(/^(이번 건은 제외|이건 제외|제외|dismiss)$/.test(value))return {action:'dismiss'}
  const delay=value.match(/^(?:(\d+)\s*분\s*(?:뒤에|후에|뒤|후|보류)|snooze\s+(\d+)\s*(?:m|min|minutes?))$/)
  if(delay){const minutes=Number(delay[1]??delay[2]);if(minutes>=1&&minutes<=10080)return {action:'snooze',minutes}}
  return null
}
