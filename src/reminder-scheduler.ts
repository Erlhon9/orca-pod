import type { ReminderRepository } from './reminders'

type Timer=ReturnType<typeof setTimeout>
interface SchedulerDeps {
  now():number
  setTimer(callback:()=>void,delay:number):Timer
  clearTimer(timer:Timer):void
  notify:Parameters<ReminderRepository['deliverDue']>[0]
  changed():void
  error():void
}

/** One worker-owned timer; independent of panel visibility, never a new process or daemon. */
export class ReminderScheduler {
  private timer:Timer|null=null
  private stopped=true
  private generation=0
  private running:Promise<void>|null=null
  constructor(private repository:ReminderRepository,private deps:SchedulerDeps){}
  start():void{this.stopped=false;void this.refresh()}
  async refresh():Promise<void>{
    if(this.stopped)return
    const generation=++this.generation
    if(this.timer!==null){this.deps.clearTimer(this.timer);this.timer=null}
    try{
      const at=await this.repository.nextNotificationAt()
      if(this.stopped||generation!==this.generation||at===null)return
      // Re-evaluate wall-clock changes and wake from sleep without repeatedly reading sessions.
      const delay=Math.max(0,Math.min(at-this.deps.now(),60_000))
      this.timer=this.deps.setTimer(()=>{this.timer=null;void this.tick()},delay)
      this.timer?.unref?.()
    }catch{if(!this.stopped)this.retry()}
  }
  private retry():void{
    this.deps.error()
    if(this.timer!==null)this.deps.clearTimer(this.timer)
    this.timer=this.deps.setTimer(()=>{this.timer=null;void this.tick()},60_000)
    this.timer?.unref?.()
  }
  private async tick():Promise<void>{
    if(this.stopped)return
    if(this.running){await this.running;return}
    const run=(async()=>{
      try{
        if(await this.repository.deliverDue(this.deps.notify,this.deps.now(),()=>!this.stopped))this.deps.changed()
        await this.refresh()
      }catch{if(!this.stopped)this.retry()}
    })()
    this.running=run
    try{await run}finally{if(this.running===run)this.running=null}
  }
  async stop():Promise<void>{
    this.stopped=true;++this.generation
    if(this.timer!==null){this.deps.clearTimer(this.timer);this.timer=null}
    await this.running
  }
}
