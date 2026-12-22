import type { FocusTask } from './focus-tasks'
export interface RacePlan { order:string[]; minutes:Record<string,number> }
export function readRacePlan(raw:unknown):RacePlan {
 const value=raw as Partial<RacePlan>|null
 return {order:Array.isArray(value?.order)?[...new Set(value.order.filter((v):v is string=>typeof v==='string'&&v.length<=4000))].slice(0,2000):[],
 minutes:Object.fromEntries(Object.entries(value?.minutes&&typeof value.minutes==='object'?value.minutes:{}).filter(([key,n])=>key.length<=4000&&Number.isInteger(n)&&n>=1&&n<=1440))}
}
export function raceTasks(tasks:FocusTask[],plan:RacePlan):FocusTask[] {
 const positions=new Map(plan.order.map((key,index)=>[key,index]))
 return [...tasks].sort((a,b)=>(positions.get(a.key)??Infinity)-(positions.get(b.key)??Infinity))
}
export function moveRaceTask(tasks:FocusTask[],plan:RacePlan,key:string,offset:number):RacePlan {
 const order=raceTasks(tasks,plan).map(task=>task.key),index=order.indexOf(key),target=index+offset
 if(index<0||target<0||target>=order.length)return plan
 ;[order[index],order[target]]=[order[target],order[index]]
 return {...plan,order}
}
