import {bombElapsed,scheduleGames,gameCapacity,gameClockId,type GameState,type GameJob,type GameTheme} from '../games'
import {paintGameArt} from './game-art'
import {h} from './ui'
import {t} from './i18n'
export function createGamesPanel(api:{move(input:{id:string;lane:number;anchor:string|null;side:'before'|'after'}):Promise<void>;select(job:GameJob):void;settings():void;estimate():void;ack(ids:{id:string;cycle:number}[]):Promise<void>;error(message:string):void}){
 const el=h('section',{class:'work-run',hidden:true,'aria-label':'Work Run'}),head=h('div',{class:'run-heading'}),scroll=h('div',{class:'run-scroll',tabindex:0,'aria-label':t('업무 시간축')}),world=h('div',{class:'run-world'}),details=h('div',{class:'run-detail'}),position=h('div',{class:'run-position'}),laneSelect=h('select',{'aria-label':t('이동할 레인')}) as HTMLSelectElement,anchor=h('select',{'aria-label':t('끼워 넣을 위치')}) as HTMLSelectElement,apply=h('button',{type:'button',class:'quiet'},t('이 위치에 넣기')) as HTMLButtonElement
 let dragging=false,pending:GameState|null|undefined=undefined
 let lastMinute=-1
 let state:GameState|null=null,selected:string|null=null,signature='',frame=0,visible=true,canvases:{canvas:HTMLCanvasElement;lane:number;position:number}[]=[],scheduled:ReturnType<typeof scheduleGames>|null=null
 const goNow=()=>{if(!scheduled)return;const span=Math.max(60000,scheduled.end-scheduled.origin),width=Number.parseFloat(world.style.width)||900;scroll.scrollLeft=Math.max(0,40+(Date.now()-scheduled.origin)/span*(width-80)-(scroll.clientWidth||600)/3)}
 const clock=(at:number)=>new Date(at).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})
 el.addEventListener('scroll',()=>tick());scroll.addEventListener('scroll',()=>tick());scroll.append(world);el.append(head,scroll,details,position);position.append(laneSelect,anchor,apply);position.hidden=true
 function controls(){if(!state)return;const selectedJob=state.jobs.find(j=>j.id===selected);position.hidden=!selectedJob||selectedJob.working||selectedJob.completedAt!==null||!selectedJob.present;if(position.hidden)return;laneSelect.replaceChildren(...Array.from({length:gameCapacity(state)},(_,i)=>h('option',{value:i},t('레인 {n}',{n:i+1}))));laneSelect.value=String(state.lanes[selected!]??scheduled?.items.find(x=>x.job.id===selected)?.lane??0);anchors()}
 function anchors(){if(!state)return;anchor.replaceChildren(h('option',{value:'end'},t('이 레인 맨 뒤')),...(scheduled?.items??[]).filter(x=>x.lane===Number(laneSelect.value)&&x.job.id!==selected&&!x.job.working&&x.job.completedAt===null&&x.job.present).flatMap(x=>[h('option',{value:JSON.stringify([x.job.id,'before'])},t('{name} 앞',{name:x.job.name})),h('option',{value:JSON.stringify([x.job.id,'after'])},t('{name} 뒤',{name:x.job.name}))]))}
 const move=async(id:string,lane:number,target:string|null,side:'before'|'after')=>{dragging=false;delete el.dataset.dragging;pending=undefined;try{await api.move({id,lane,anchor:target,side})}catch{api.error(t('업무 이동을 저장하지 못했습니다'))}}
 el.addEventListener('dragend',()=>{dragging=false;delete el.dataset.dragging;el.querySelectorAll<HTMLElement>('[data-insert]').forEach(node=>delete node.dataset.insert);if(pending!==undefined){const next=pending;pending=undefined;update(next)}})
 laneSelect.addEventListener('change',anchors);apply.addEventListener('click',()=>{const [id,side]=anchor.value==='end'?[null,'before']:JSON.parse(anchor.value);if(selected)void move(selected,Number(laneSelect.value),id,side)})
 function update(value:GameState|null,now=Date.now()){
  if(dragging){pending=value;return}
  state=value;const enabled=!!value?.settings.enabled&&value.settings.race;el.hidden=!enabled;if(!enabled){canvases=[];return}const s=value!
  const plan=scheduleGames(s,now);scheduled=plan
  lastMinute=Math.floor(now/60000)
  const sig=JSON.stringify([s.settings,s.jobs.map(({sourceVersion,...job})=>job),s.estimates,s.order,s.lanes,lastMinute]);if(sig===signature){tick(now);return}const firstDraw=signature==='';signature=sig;const oldPositions=new Map([...el.querySelectorAll<HTMLElement>('.run-job')].map(node=>[node.dataset.runId!,node.getBoundingClientRect()]));el.dataset.theme=s.settings.theme;const oldScroll=scroll.scrollLeft,oldVertical=el.scrollTop
  const completed=s.jobs.filter(j=>j.completedAt!==null).length,running=s.jobs.filter(j=>j.working&&j.present&&j.completedAt===null).length,waiting=s.jobs.filter(j=>!j.working&&j.present&&j.completedAt===null).length
  head.replaceChildren(h('strong',null,'Work Run'),h('span',{class:'run-counts'},t('진행 {r} · 대기 {q} · 완료 {d}',{r:running,q:waiting,d:completed})),h('span',{class:'run-eta'},plan.finishAt?t('전체 예상 종료 {time}',{time:clock(plan.finishAt)}):plan.overflow?t('실제 진행이 계획 한도를 넘었습니다'):t('추정 대기 {n}개',{n:plan.unknown})),h('button',{type:'button',class:'quiet run-estimate',onClick:api.estimate},t('관제로 예상 정리')),h('button',{type:'button',class:'quiet run-current','aria-label':t('현재 위치로'),onClick:goNow},t('지금')),h('button',{type:'button',class:'quiet run-settings','aria-label':t('게임 설정'),onClick:api.settings},'⚙'))
  const span=Math.max(60000,plan.end-plan.origin),width=Math.min(24000,Math.max(900,span/60000*14));world.style.width=width+'px';world.replaceChildren();canvases=[]
  const axis=h('div',{class:'run-axis'},h('span',null,clock(plan.origin)),h('span',{class:'run-now-label'},t('지금')),h('span',null,plan.finishAt?clock(plan.finishAt):t('미정')));world.append(axis)
  const count=Math.max(s.settings.parallel,...plan.items.map(x=>x.lane+1));for(let lane=0;lane<count;lane++){
   const entries=plan.items.filter(x=>x.lane===lane),current=entries.find(x=>x.job.working),canvas=h('canvas',{width:1120,height:73,'aria-hidden':'true'}) as HTMLCanvasElement,track=h('div',{class:'run-track'},canvas,h('span',{class:'run-now-marker'})),timeline=h('div',{class:'run-timeline'}),row=h('div',{class:'run-lane'},h('div',{class:'run-lane-title'},h('small',null,String(lane+1).padStart(2,'0')),h('span',null,current?.job.name??t('다음 업무')),h('small',null,s.settings.theme==='cats'?(lane===0?t('검은 고양이'):t('고양이 {n}',{n:lane+1})):s.settings.theme==='rail'?t('기차 {n}',{n:lane+1}):t('배 {n}',{n:lane+1}))),track,timeline)
   canvases.push({canvas,lane,position:Math.max(0,Math.min(1,(now-plan.origin)/span))});timeline.addEventListener('dragover',e=>{e.preventDefault()});timeline.addEventListener('drop',e=>{e.preventDefault();const id=e.dataTransfer?.getData('text/plain');if(id)void move(id,lane,null,'before')})
   for(const entry of entries){const {job}=entry,done=job.completedAt!==null,editable=!done&&!job.working&&job.present,block=h('button',{type:'button',class:'run-job'+(done?' done':job.working?' running':' queued')+(entry.unknown?' unknown':''),'data-run-id':job.id,style:{left:(40+Math.max(0,(entry.start-plan.origin)/span)*(width-80))+'px',width:Math.max(16,(entry.end-entry.start)/span*(width-80)-4)+'px'},title:job.name},h('b',null,(done?'✓ ':'')+job.name),h('small',null,done?t('완료'):!job.present?t('현재 대상을 찾지 못했습니다'):entry.unknown?t('추정 미정'):t('약 {n}분',{n:s.estimates[job.id]?.minutes??0})))
    block.draggable=editable;block.setAttribute('draggable',String(editable));block.addEventListener('click',()=>{selected=job.id;details.replaceChildren(h('span',null,job.name),h('button',{type:'button',class:'quiet',disabled:!job.present,onClick:()=>api.select(job)},t('업무 보기')));controls()})
    block.addEventListener('dragstart',e=>{if(!editable){e.preventDefault();return}selected=job.id;dragging=true;el.dataset.dragging='true';e.dataTransfer?.setData('text/plain',job.id)});block.addEventListener('dragover',e=>{if(!editable)return;e.preventDefault();e.stopPropagation();const before=e.clientX<block.getBoundingClientRect().left+block.getBoundingClientRect().width/2;block.dataset.insert=before?'before':'after'});block.addEventListener('dragleave',()=>delete block.dataset.insert);block.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();const id=e.dataTransfer?.getData('text/plain');if(id)void move(id,lane,job.id,block.dataset.insert==='after'?'after':'before');delete block.dataset.insert});timeline.append(block)
   }
   timeline.append(h('span',{class:'run-now-marker'}));world.append(row)
  }
  const footer=h('div',{class:'run-scroll-hint'},h('span',null,t('완료 기록 유지 · 위아래/좌우로 스크롤')),h('button',{type:'button',class:'quiet',onClick:()=>{scroll.scrollLeft=Math.max(0,40+(now-plan.origin)/span*(width-80)-scroll.clientWidth/3)}},t('현재 위치로')));world.append(footer);scroll.scrollLeft=oldScroll;el.scrollTop=oldVertical;if(firstDraw)goNow();controls();if(!s.settings.reducedMotion&&!matchMedia('(prefers-reduced-motion: reduce)').matches)for(const node of el.querySelectorAll<HTMLElement>('.run-job')){const old=oldPositions.get(node.dataset.runId!);if(old&&typeof node.animate==='function'){const next=node.getBoundingClientRect(),x=old.left-next.left,y=old.top-next.top;if(x||y)node.animate([{transform:`translate(${x}px,${y}px)`},{transform:'translate(0,0)'}],{duration:280,easing:'ease-out'})}}tick(now)
 }
 function tick(now=Date.now()){
  if(!state||el.hidden||!visible||document.visibilityState==='hidden')return
  if(Math.floor(now/60000)!==lastMinute){signature='';update(state,now);return}
  const plan=scheduled;if(!plan)return;const span=Math.max(60000,plan.end-plan.origin),p=Math.max(0,Math.min(1,(now-plan.origin)/span));const plotWidth=Number.parseFloat(world.style.width)||900,plotX=40+p*(plotWidth-80);el.querySelectorAll<HTMLElement>('.run-now-marker').forEach(n=>n.style.left=plotX+'px');const label=el.querySelector<HTMLElement>('.run-now-label');if(label)label.style.left=plotX+'px'
  if(!state.settings.reducedMotion&&!matchMedia('(prefers-reduced-motion: reduce)').matches)frame++
  const viewport=Math.max(180,scroll.clientWidth||el.clientWidth||600),worldWidth=Number.parseFloat(world.style.width)||900,view=el.getBoundingClientRect()
  for(const it of canvases){const bounds=it.canvas.parentElement!.getBoundingClientRect();if(bounds.bottom<view.top||bounds.top>view.bottom)continue;const height=Number.parseFloat(getComputedStyle(it.canvas.parentElement!).height)||52,scale=height/73,nativeWidth=Math.ceil(viewport/scale);if(it.canvas.width!==nativeWidth)it.canvas.width=nativeWidth;it.canvas.style.width=viewport+'px';it.canvas.style.height=height+'px';it.canvas.style.left=scroll.scrollLeft+'px';const title=it.canvas.parentElement?.parentElement?.querySelector<HTMLElement>('.run-lane-title');if(title){title.style.left=scroll.scrollLeft+'px';title.style.width=viewport+'px'}paintGameArt(it.canvas,frame,state.settings.theme,it.lane,(40+p*(worldWidth-80)-scroll.scrollLeft)/viewport)}
  const startLabel=el.querySelector<HTMLElement>('.run-axis>span:first-child');if(startLabel)startLabel.style.visibility=plotX<100?'hidden':''
 }
 return {el,update,tick,visible:(on:boolean)=>{visible=on;if(on)tick()},invalidate:()=>signature=''}
}
function timerFire(node:HTMLElement,on:boolean,reduced:boolean):void{
 node.classList.toggle('timer-burning',on)
 node.classList.toggle('timer-fire-still',on&&reduced)
 const flame=node.querySelector<HTMLElement>(':scope > .timer-fire')
 if(on&&!flame)node.append(h('span',{class:'timer-fire','aria-hidden':'true'}))
 else if(!on)flame?.remove()
}
export function paintBombs(root:ParentNode,state:GameState,now=Date.now()):{id:string;cycle:number}[]{
 const fired:{id:string;cycle:number}[]=[],enabled=state.settings.enabled&&state.settings.bombs,budget=state.settings.budgetMinutes*60000
 for(const node of root.querySelectorAll<HTMLElement>('[data-game-card], [data-game-session]')){
  const clocks=node.hasAttribute('data-game-card')?Object.values(state.clocks).filter(c=>c.workspaceId===node.dataset.gameWorkspace):[state.clocks[gameClockId(node.dataset.gameWorkspace!,node.dataset.gameSession!)]].filter(Boolean)
  const active=clocks.filter(c=>c&&(c.startedAt!==null||c.elapsedMs>0)&&!c.working),elapsed=Math.max(0,...active.map(c=>bombElapsed(c,now))),on=enabled&&active.length>0&&!node.classList.contains('gc-sess'),p=on?Math.max(0,1-elapsed/budget):1
  node.classList.toggle('game-bomb',on);node.classList.toggle('game-bomb-expired',on&&p===0);node.classList.toggle('game-bomb-critical',on&&p>0&&p<=.2&&!state.settings.reducedMotion);node.style.setProperty('--bomb-progress',String((1-p)*100));node.style.setProperty('--bomb-color',p<=.2?'246,112,94':p<.5?'234,183,87':'139,185,110')
  let rim=node.querySelector<SVGSVGElement>(':scope > .game-bomb-rim')
  if(on&&!rim){const ns='http://www.w3.org/2000/svg';rim=document.createElementNS(ns,'svg');rim.classList.add('game-bomb-rim');rim.setAttribute('aria-hidden','true');const path=document.createElementNS(ns,'rect');for(const [key,value] of Object.entries({x:'1',y:'1',width:'calc(100% - 2px)',height:'calc(100% - 2px)',rx:'5',pathLength:'100'}))path.setAttribute(key,value);rim.append(path);node.append(rim)}
  if(!on)rim?.remove()
  let readout=node.querySelector<HTMLElement>(':scope > .game-timer-readout, :scope > .gc-head > .game-timer-readout, :scope > .gc-progress > .game-timer-readout, :scope > .game-timer-summary > .game-timer-readout')
  if(on){if(!readout){readout=h('span',{class:'game-timer-readout'});let host=node.querySelector<HTMLElement>(':scope > .game-timer-summary');if(node.hasAttribute('data-game-card')){if(!host){host=h('div',{class:'game-timer-summary'});node.append(host)}host.append(readout)}else node.append(readout)}const minutes=Math.max(1,Math.ceil(Math.abs(budget-elapsed)/60000));const text=elapsed>=budget?t('{n}분 초과',{n:minutes}):t('남은 {n}분',{n:minutes});if(readout.textContent!==text)readout.textContent=text;readout.title=node.hasAttribute('data-game-card')&&active.length>1?t('가장 오래 기다린 세션 기준'):t('응답 후 대기 시간');readout.classList.toggle('expired',elapsed>=budget)}else {readout?.remove();node.querySelector(':scope > .game-timer-summary')?.remove()}

  // Graph cards summarize their sessions; never render fire or duplicate badges inside a card.
  timerFire(node,on&&p===0&&state.settings.fire,state.settings.reducedMotion)
  node.classList.remove('game-bomb-burst')

 }
 for(const label of root.querySelectorAll<HTMLElement>('[data-game-group]')){const ids=JSON.parse(label.dataset.gameGroup!) as string[];let urgent=0,expired=0;for(const c of Object.values(state.clocks)){if(!enabled||!ids.includes(c.workspaceId)||c.working||c.startedAt===null&&c.elapsedMs===0)continue;const p=bombElapsed(c,now)/budget;if(p>=1)expired++;else if(p>=.5)urgent++}label.hidden=!urgent&&!expired;label.closest('.gh')?.classList.toggle('game-group-warning',urgent+expired>0);label.closest('.gh')?.classList.toggle('game-group-overdue',expired>0);label.textContent=expired?t('초과 {n}',{n:expired}):t('임박 {n}',{n:urgent});label.classList.toggle('expired',!!expired);const group=label.closest<HTMLElement>('.gh');if(group)timerFire(group,expired>0&&state.settings.fire,state.settings.reducedMotion)}
 return [...new Map(fired.map(item=>[item.id,item])).values()]
}
