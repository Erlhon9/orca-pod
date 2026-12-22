import { raceTasks, type RacePlan } from '../task-race'
import { taskRace } from './task-race'
// 그래프에서 선택한 작업의 맥락과 질문·지시를 한 관제에서 이어간다.
import { currentLang, t, tt } from './i18n'
import { CONTROL_AGENTS, type ControlProvider, type ControlAgentOption } from '../control-agents'
import type { AgentView, Snapshot, WorkspaceView } from '../model'
import type { ChatItem } from '../transcript'
import { attachments, type AttachmentDraftItem } from './attach'
import { latestBriefing, readControlTurns, scopeKey, turnForItem, type ControlTurn } from '../control-turns'
import { workFingerprint, type WorkMemory } from '../work-memory'
import type { WorkPriority } from '../work-priority'
import { priorityBadge } from './priority-badge'
import { readQuestions } from '../questions'
import type { TopicPlan } from '../topic-plan'
import type { WatchNote, WatchScope, WatchSettings } from '../control-watch'
import { addTarget, controlMessage, ControlMessageTooLongError, MissingControlTargetError, resolveTarget, targetKey, type ControlTarget } from './control-targets'
import { markdown, renderChat } from './chat'
import { fly, shake } from './fx'
import { closeMenu, hideHover, openMenu, openSheet, type MenuItem } from './overlays'
import { agoFull, avatar, clip, fill, h, icon } from './ui'
import type {AttentionItem,AttentionView} from './focus'
import type { ReminderItem, ReminderView } from '../reminders'
import { reminderContent } from './reminders'
import { controlRecords, recentControlRecord, type ControlRecord } from '../control-records'
import { contextExcerpt } from '../focus-flow'
import {focusTasks,taskKey} from '../focus-tasks'
import {workFocus} from './work-focus'

export interface ControllerApi {
  snap(): Snapshot | null
  call<T = any>(name: string, input?: unknown, quiet?: boolean): Promise<T>
  toast(message: string, kind?: 'ok' | 'err'): void
  openUrl(url: string): void
  memory(id: string): WorkMemory | undefined
  source(w: WorkspaceView, a?: AgentView): void
  select(target: ControlTarget | null): void
  onOpen(open: boolean): void
  reviewTopics(plan: TopicPlan): void
  openSettings(): void
  includesFocusWorkspace(id:string,allowMissing?:boolean):boolean
  race?():{enabled:boolean;plan:RacePlan}
  changeRace?(plan:RacePlan):void
  showReminders():boolean
  watchScope(): WatchScope
  history?():{key:string;empty?:boolean;content():HTMLElement}|null
  priority(w:WorkspaceView):WorkPriority|null
  editPriority(w:WorkspaceView,anchor:HTMLElement):void
  attentionChanged?(value:AttentionView):void
}

export interface ControlView {
  provider?: ControlProvider
  terminal?: string | null
  items: ChatItem[]
  live: string
  busy: boolean
  since: number
  sessionId: string | null
  error: string | null
  rev?: number
  requestId?: string | null
  turns?: ControlTurn[]
  memoryError?: boolean
  topicPlan?: TopicPlan | null
  topicError?: string | null
  watch?: {settings:WatchSettings;notes:WatchNote[];error:string|null;saving:boolean}
}

const EMPTY_ATTENTION:AttentionView={current:null,items:[],snoozed:0,recent:[]}

const OPEN_KEY = 'pod.dock.open'
const EMPTY: ControlView = { items: [], live: '', busy: false, since: 0, sessionId: null, error: null, rev: 0 }

export function createController(api: ControllerApi) {
  const el = h('div', { class: 'dock control' })
  let view: ControlView = EMPTY
  let open = false
  try {
    open = localStorage.getItem(OPEN_KEY) === '1'
  } catch {}

  const head = h('div', { class: 'dk-row' })
  const previewEl = h('button', { class: 'dk-preview', title: t('펼치기') })
  const chatBox = h('div', { class: 'convo dk-chat' })
  const chatInner = h('div', { class: 'convo-inner' })
  chatBox.append(chatInner)
  const area = h('textarea', { rows: 1, placeholder: t('관제에게 (Enter 보내기 · Shift+Enter 줄바꿈)') }) as HTMLTextAreaElement
  const send = h('button', { class: 'send', title: t('보내기 (Enter)'), disabled: true }, icon('send')) as HTMLButtonElement
  const composer = h('div', { class: 'composer stack dk-composer' })
  const contextBox = h('section', { class: 'dk-context', 'aria-label': t('작업 맥락') })
  const attentionBox = h('section', { class: 'dk-attention', 'aria-label': t('집중할 일') })
  const reminderBox=h('div',{class:'dk-reminders',hidden:true})
  let reminders:ReminderView|null=null,reminderError='',reminderBusy=false,loadingReminders=false,reminderSig=''
  const draftNotice = h('div', { class: 'dk-draft-note', role: 'status' })
  const errorNotice = h('div', { class: 'dk-error', role: 'alert', hidden:true })
  let sendError=''
  const targetTray = h('div', { class: 'dk-targets', hidden: true, 'aria-label': t('선택한 대상') })
  let targets: ControlTarget[] = []
  let focusTarget:ControlTarget|null=null
  let focusGlobal=false
  let inspectCompleted=false
  const sessionAttempts=new Map<string,{signature:string;text:string;id:string}>()
  const drafts = new Map<string, { text: string; images: AttachmentDraftItem[] }>()
  const briefings = new Map<string, ControlTurn | null>()
  let sendingKey: string | null = null
  let sending = false
  let changingProvider = false
  let checkingWatch=false
  const syncSend = () => {
    send.disabled = sending || changingProvider || (!(focusMode&&!focusGlobal&&focusTarget?.sessionKey)&&view.busy) || (!area.value.trim() && pics.count() === 0)
    if(focusMode&&!focusGlobal&&focusTarget){const resolved=resolveTarget(api.snap(),focusTarget);if(!resolved||resolved.workspace.status==='completed')send.disabled=true}
    const briefButton = contextBox.querySelector<HTMLButtonElement>('.dk-request-brief')
    if (briefButton) briefButton.disabled = sending || changingProvider || view.busy || !!area.value.trim() || pics.count() > 0 || view.provider !== 'claude' && view.provider !== 'codex'
    if(api.history?.())send.disabled=true
    const locked = !!api.history?.() || sending && sendingKey === currentDraftKey()
    area.readOnly = locked
    pics.lock(locked)
  }
  function renderTargets(): void {
    const visibleTargets=focusMode?(!focusGlobal&&focusTarget?[focusTarget]:[]):targets
    targetTray.hidden = false
    targetTray.replaceChildren(...visibleTargets.map(target => {
      const resolved = resolveTarget(api.snap(), target)
      const w = resolved?.workspace
      const a = resolved?.agent
      const name = w?.name ?? t('선택한 대상을 찾을 수 없어요. 다시 선택해 주세요.')
      const label = a ? `${name} · ${a.title}` : name
      return h('div', { class: 'dk-target', 'data-target-key': targetKey(target), title: [w?.repo, name, a?.title].filter(Boolean).join(' › ') },
        a ? avatar(a, 'sm') : icon('folder'),
        h('span', { class: 'dk-target-label' }, label),
        h('button', { type: 'button', class: 'dk-target-remove', title: t('대상 빼기'), 'aria-label': t('{name} 빼기', { name: label }), onClick: () => {
          if(focusMode)useControl()
          else changeTargets(targets.filter(item => targetKey(item) !== targetKey(target)))
        } }, icon('x')))
    }))
    targetTray.hidden = !visibleTargets.length
    area.placeholder = focusMode&&!focusGlobal&&focusTarget?t('이 세션에 할 말이나 다음 요청을 적어주세요…'):visibleTargets.length?t('선택한 대상에 관해 질문하거나 지시하세요…'):t('관제에게 (Enter 보내기 · Shift+Enter 줄바꿈)')
    focusScope.hidden=!focusMode
    focusScope.textContent=focusGlobal?t('관제'):focusTarget?t('이 세션'):t('관제')
    focusScope.title=focusGlobal?t('업무로 돌아가기'):t('전체 업무를 관제와 정리하기')
  }
  const focusScope=h('button',{class:'quiet dk-focus-scope',type:'button',hidden:true,onClick:()=>focusGlobal?changeFocusTarget(focusTarget):useControl()},t('관제')) as HTMLButtonElement
  const pics = attachments(composer, area, { call: (n, i, q) => api.call(n, i, q), toast: (m, k) => api.toast(m, k), onChange: syncSend })
  const recordsButton=h('button',{type:'button',class:'icon-btn dk-records',title:t('기록'),'aria-label':t('기록'),onClick:()=>showRecords()},icon('book')) as HTMLButtonElement
  composer.append(targetTray, pics.tray, h('div', { class: 'composer-row' }, focusScope,pics.button, area, recordsButton,head,send))
  const content = h('div',{class:'control-content'},attentionBox,reminderBox,contextBox,chatBox)
  el.append(previewEl, content, errorNotice, draftNotice, composer)
  let focusMode=false
  let attention:AttentionView=EMPTY_ATTENTION
  let allAttention:AttentionView=EMPTY_ATTENTION
  let loadingAttention=false
  let attentionError=''
  const hasDraft=()=>!!area.value.trim()||pics.count()>0||sending
  const refreshFocusIfNeeded=()=>{reconcileFocusTarget();renderAttention();renderTargets();syncSend()}
  function currentDraftKey():string {return focusMode?(focusGlobal?'focus-global':focusTarget?`focus-work:${scopeKey([focusTarget])}`:'focus-global'):scopeKey(targets)}
  const baseTaskQueue=()=>focusTasks(Object.values(api.snap()?.workspaces??{}).filter(w=>api.includesFocusWorkspace(w.id)),api.memory,api.priority)
  const taskQueue=()=>{const tasks=baseTaskQueue(),race=api.race?.();return race?.enabled?raceTasks(tasks,race.plan):tasks}
  function reconcileFocusTarget():void {
    if(!focusMode||focusGlobal||hasDraft())return
    const resolved=focusTarget?resolveTarget(api.snap(),focusTarget):null
    if(resolved&&(resolved.workspace.status!=='completed'||inspectCompleted)&&api.includesFocusWorkspace(resolved.workspace.id))return
    const task=taskQueue()[0];focusTarget=task?{workspaceId:task.work.id,sessionKey:task.agent?.key??null}:null
    inspectCompleted=false
    const saved=drafts.get(currentDraftKey());if(saved){drafts.delete(currentDraftKey());area.value=saved.text;pics.restore(saved.images)}
  }
  function nextTask():void {
    const queue=taskQueue();if(!queue.length)return
    const index=queue.findIndex(task=>task.key===taskKey(focusTarget?.workspaceId??'',focusTarget?.sessionKey??null)),next=queue[(index+1)%queue.length]
    changeFocusTarget({workspaceId:next.work.id,sessionKey:next.agent?.key??null})
  }
  function changeFocusTarget(target:ControlTarget|null):void {
    if(sending||api.history?.()||!focusGlobal&&JSON.stringify(target)===JSON.stringify(focusTarget))return
    const previous=currentDraftKey(),saved={text:area.value,images:pics.take()}
    if(saved.text||saved.images.length)drafts.set(previous,saved)
    else drafts.delete(previous)
    focusTarget=target;focusGlobal=false;inspectCompleted=!!target&&api.snap()?.workspaces[target.workspaceId]?.status==='completed'
    const restored=drafts.get(currentDraftKey());drafts.delete(currentDraftKey())
    area.value=restored?.text??'';pics.restore(restored?.images??[])
    update()
  }
  function useControl(reorganize=false):void {
    if(sending||api.history?.())return
    if(!focusGlobal){
      const previous=currentDraftKey(),saved={text:area.value,images:pics.take()}
      if(saved.text||saved.images.length)drafts.set(previous,saved);else drafts.delete(previous)
      focusGlobal=true
      const restored=drafts.get(currentDraftKey());drafts.delete(currentDraftKey())
      area.value=restored?.text??'';pics.restore(restored?.images??[])
    }
    if(reorganize&&!area.value.trim())area.value=t('완료 처리하지 않은 업무들을 살펴보고 지금 이어갈 작업과 다음 행동을 제안해줘. 질문이 없는 세션도 포함하고, 진행 중인 일과 따로 확인할 소식을 구분해줘.')
    update();area.focus()
  }
  let attentionSig=''
  const disclosures=new Map<string,boolean>()
  const reminderDisclosures=new Map<string,boolean>()
  function renderReminders():void{
    reminderBox.hidden=!focusMode||!api.showReminders()||!!api.history?.()
    if(reminderBox.hidden)return
    const includes=(item:ReminderItem)=>api.includesFocusWorkspace(item.workspaceId,true)
    const scoped=reminders?{...reminders,items:reminders.items.filter(includes),upcoming:reminders.upcoming.filter(includes),dismissed:reminders.dismissed.filter(includes)}:null
    const locked=sending||reminderBusy
    const next=JSON.stringify([scoped&&[scoped.items,scoped.upcoming,scoped.dismissed,scoped.notificationsEnabled],reminderError,locked])
    if(next===reminderSig)return
    reminderSig=next
    const scroll=content.scrollTop
    for(const details of reminderBox.querySelectorAll<HTMLDetailsElement>('[data-reminder-disclosure]'))reminderDisclosures.set(details.dataset.reminderDisclosure!,details.open)
    reminderBox.replaceChildren()
    if(reminderError)reminderBox.append(h('p',{class:'reminder-error',role:'status'},reminderError))
    const body=scoped?reminderContent(scoped,{locked,select:item=>changeFocusTarget({workspaceId:item.workspaceId,sessionKey:item.sessionKey}),change:(item,action)=>void changeReminder(item,action)}):null
    if(body)reminderBox.append(body)
    for(const details of reminderBox.querySelectorAll<HTMLDetailsElement>('[data-reminder-disclosure]'))if(reminderDisclosures.has(details.dataset.reminderDisclosure!))details.open=reminderDisclosures.get(details.dataset.reminderDisclosure!)!
    content.scrollTop=scroll
  }
  function receiveReminders(value:ReminderView):void{
    if(!value||!Array.isArray(value.items)||!Array.isArray(value.upcoming)||!Array.isArray(value.dismissed))return
    reminders=value;reminderError='';renderReminders()
  }
  async function observeReminders():Promise<void>{
    if(!focusMode||!api.showReminders()||loadingReminders)return
    loadingReminders=true
    try{receiveReminders(await api.call<ReminderView>('pod.reminders.view',{},true))}catch{reminderError=t('리마인드를 불러오지 못했습니다');renderReminders()}finally{loadingReminders=false}
  }
  async function changeReminder(item:ReminderItem,action:'later'|'dismiss'|'restore'|'retry'):Promise<void>{
    if(sending||reminderBusy||api.history?.())return
    reminderBusy=true;renderReminders()
    try{receiveReminders(await api.call<ReminderView>('pod.reminders.change',{id:item.id,fingerprint:item.fingerprint,action,...(action==='later'?{minutes:60}:{})},true))}
    catch{reminderError=t('리마인드를 저장하지 못했습니다. 다시 시도해 주세요.')}
    finally{reminderBusy=false;renderReminders()}
  }
  function reminderSettings():HTMLElement{
    const input=h('select',{'data-setting':'reminderNotifications',disabled:true},h('option',{value:'on'},t('켜짐')),h('option',{value:'off'},t('꺼짐'))) as HTMLSelectElement
    const error=h('small',{class:'settings-save-error',role:'status'})
    let enabled=true
    const accept=(value:ReminderView)=>{enabled=value.notificationsEnabled;input.value=enabled?'on':'off';input.disabled=false;receiveReminders(value)}
    void api.call<ReminderView>('pod.reminders.view',{},true).then(accept).catch(()=>{error.textContent=t('알림 설정을 불러오지 못했습니다')})
    input.addEventListener('change',()=>{
      input.disabled=true;error.textContent=''
      void api.call<ReminderView>('pod.reminders.configure',{notificationsEnabled:input.value==='on'},true).then(accept).catch(()=>{input.value=enabled?'on':'off';input.disabled=false;error.textContent=t('알림 설정을 저장하지 못했습니다')})
    })
    return h('section',{class:'settings-section'},h('h3',null,t('알림')),
      h('label',{class:'settings-row'},h('span',null,t('예약 알림'),h('small',null,t('패널을 닫아도 알림을 보냅니다. Orca 종료·Mac 잠자기 중에는 다시 실행하거나 깨어난 뒤 알립니다.'))),input),error)
  }
  function renderAttention():void {
    renderReminders()
    const snapshot=api.snap()
    const workspaces=Object.values(snapshot?.workspaces??{}).filter(w=>api.includesFocusWorkspace(w.id))
    const totalSessions=Object.values(snapshot?.workspaces??{}).reduce((n,work)=>n+work.agents.length,0)
    const refs=[attention.current,...attention.recent].filter((v):v is AttentionItem=>!!v).map(item=>{
      const w=snapshot?.workspaces[item.workspaceId];return [w?.id,w?.repo,w?.name,w?.agents.map(a=>[a.key,a.title])]
    })
    const next=JSON.stringify([api.race?.(),focusMode,focusTarget,attention,attentionError,sending,!!api.history?.(),!!snapshot,totalSessions,workspaces.map(w=>[w.id,w.name,w.repo,w.status,w.lastActivityAt,w.pr,w.comment,api.memory(w.id),api.priority(w),w.agents.map(a=>[a.key,a.title,a.state,a.prompt,a.lastMessage,a.updatedAt])]),refs])
    if(next===attentionSig)return
    attentionSig=next
    const scroll=content.scrollTop
    const flowScroll=attentionBox.querySelector('.flow-list')?.scrollTop??0
    const focused=document.activeElement as HTMLElement|null
    const focusedRow=focused?.matches('.flow-work')?[focused.dataset.flowWorkspace,focused.dataset.flowSession]:null
    const focusKey=focused?.dataset.focusKey
    for(const details of attentionBox.querySelectorAll<HTMLDetailsElement>('[data-disclosure]'))disclosures.set(details.dataset.disclosure!,details.open)
    const racePositions=new Map([...attentionBox.querySelectorAll<HTMLElement>('[data-race-key]')].map(node=>[node.dataset.raceKey!,node.getBoundingClientRect().top]))
    attentionBox.replaceChildren()
    if(!focusMode) return
    if(attentionError) attentionBox.append(h('div',{class:'dk-attention-error',role:'status'},attentionError))
    const race=api.race?.()
    if(race?.enabled&&!api.history?.())attentionBox.append(taskRace(taskQueue(),race.plan,focusTarget?taskKey(focusTarget.workspaceId,focusTarget.sessionKey):null,sending,task=>changeFocusTarget({workspaceId:task.work.id,sessionKey:task.agent?.key??null}),plan=>api.changeRace?.(plan)))
    attentionBox.append(...workFocus({attention,snapshot,workspaces,tasks:taskQueue(),selected:focusTarget,
      select:target=>changeFocusTarget(target),next:nextTask,settings:api.openSettings,
      compose:()=>{if(focusGlobal)changeFocusTarget(focusTarget);area.focus()},reorganize:()=>useControl(true),
      locked:sending||!!api.history?.(),source:item=>{
      const w=api.snap()?.workspaces[item.workspaceId]
      if(w)api.source(w,item.sessionKey?w.agents.find(a=>a.key===item.sessionKey):undefined)
    }}))
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)for(const node of attentionBox.querySelectorAll<HTMLElement>('[data-race-key]')){const previous=racePositions.get(node.dataset.raceKey!);if(previous!==undefined&&typeof node.animate==='function')node.animate([{transform:`translateY(${previous-node.getBoundingClientRect().top}px)`},{transform:'translateY(0)'}],{duration:280,easing:'ease-out'})}
    // 새 소식은 인박스에서 알린다. 입력 중인 작업을 다른 카드로 교체하지 않는다.
    for(const details of attentionBox.querySelectorAll<HTMLDetailsElement>('[data-disclosure]'))if(disclosures.has(details.dataset.disclosure!))details.open=disclosures.get(details.dataset.disclosure!)!
    const selectedRow=attentionBox.querySelector('.flow-work[aria-pressed=true]');const completed=selectedRow?.closest<HTMLDetailsElement>('.flow-completed');if(completed)completed.open=true
    if(focusedRow){const row=[...attentionBox.querySelectorAll<HTMLButtonElement>('.flow-work')].find(row=>row.dataset.flowWorkspace===focusedRow[0]&&row.dataset.flowSession===focusedRow[1]);if(row){for(const other of attentionBox.querySelectorAll<HTMLButtonElement>('.flow-work'))other.tabIndex=other===row?0:-1;row.focus({preventScroll:true})}}
    if(focusKey)[...attentionBox.querySelectorAll<HTMLElement>('[data-focus-key]')].find(node=>node.dataset.focusKey===focusKey)?.focus({preventScroll:true})
    content.scrollTop=scroll
    const flowList=attentionBox.querySelector('.flow-list');if(flowList)flowList.scrollTop=flowScroll
  }
  function scopedAttention(next:AttentionView):AttentionView {
    const visible=next.items.filter(item=>api.includesFocusWorkspace(item.workspaceId))
    return {...next,items:visible,current:visible.find(item=>item.id===next.current?.id)??visible[0]??null,recent:next.recent.filter(item=>api.includesFocusWorkspace(item.workspaceId))}
  }
  function receiveAttention(next:AttentionView):void {
    if(!next||!Array.isArray(next.items)||!Array.isArray(next.recent))return
    api.attentionChanged?.(next)
    allAttention=next
    next=scopedAttention(next)
    attentionError=''
    if(!focusMode){attention=next;return}
    attention=next;reconcileFocusTarget();renderAttention();renderTargets();syncSend()
  }
  async function observeAttention():Promise<void>{
    void observeReminders()
    if(loadingAttention)return
    loadingAttention=true
    try { receiveAttention(await api.call<AttentionView>('pod.attention.view',{},true)) } catch {attentionError=t('집중 항목을 불러오지 못했습니다.');renderAttention()} finally {loadingAttention=false}
  }
  previewEl.addEventListener('click', () => setOpen(true))

  function setOpen(v: boolean): void {
    open = v
    try {
      localStorage.setItem(OPEN_KEY, v ? '1' : '0')
    } catch {}
    sig = ''
    if (!open) el.classList.remove('reading')
    update()
    api.onOpen(open)
  }

  function changeTargets(next: ControlTarget[], expand = false): void {
    if (scopeKey(next) !== scopeKey(targets)) {
      const saved = { text: area.value, images: pics.take() }
      const previous = scopeKey(targets)
      if (saved.text || saved.images.length) drafts.set(previous, saved)
      else drafts.delete(previous)
      targets = next
      const restored = drafts.get(scopeKey(next))
      drafts.delete(scopeKey(next))
      area.value = restored?.text ?? ''
      pics.restore(restored?.images ?? [])
      draftNotice.textContent = saved.text || saved.images.length ? t('이전 대상의 초안을 보관했어요. 다시 선택하면 이어 쓸 수 있어요.') : ''
      contextSig = ''
    }
    api.select(targets.length === 1 ? targets[0] : null)
    if (expand && !open) setOpen(true)
    else update()
    const key = scopeKey(targets)
    if (targets.length === 1 && !briefings.has(key)) {
      briefings.set(key, null)
      void api.call<ControlTurn | null>('pod.control.briefing', { targets: targets.map(x => ({ ...x })) }, true).then(value => {
        const saved = readControlTurns([value])[0]
        if (saved && saved.status === 'complete' && scopeKey(saved.targets) === key) briefings.set(key, saved)
        if (scopeKey(targets) === key) { contextSig = ''; renderContext(); syncSend() }
      }).catch(() => {})
    }
  }

  area.addEventListener('input', refreshFocusIfNeeded)
  const submit = async (kind: 'message' | 'briefing' = 'message') => {
    if (api.history?.() || send.disabled || sending) return
    const submitted = focusMode&&kind==='message'?(!focusGlobal&&focusTarget?[{...focusTarget}]:[]):targets.map(target => ({ ...target }))
    const submittedKey = currentDraftKey()
    const submittedText = area.value
    const direct=focusMode&&!focusGlobal&&kind==='message'&&submitted[0]?.sessionKey?submitted[0]:null
    if(!open)setOpen(true)
    sig=''
    sendingKey = submittedKey
    sending = true
    sendError='';errorNotice.hidden=true
    syncSend()
    try {
      const said = area.value.trim() || t(`사진 {n}장`, { n: pics.count() })
      if(direct){
        controlMessage(api.snap(),[direct],submittedText)
        let attempt=sessionAttempts.get(submittedKey)
        const signature=JSON.stringify([submittedText,pics.key()])
        if(!attempt||attempt.signature!==signature){attempt={signature,text:await pics.compose(submittedText),id:crypto.randomUUID()};sessionAttempts.set(submittedKey,attempt)}
        const receipt=await api.call<{status:string}>('pod.session.send',{id:attempt.id,workspaceId:direct.workspaceId,sessionKey:direct.sessionKey,text:attempt.text},true)
        if(receipt.status!=='accepted')throw new Error(t('전달 결과가 불명확해요. 원문에서 확인해 주세요.'))
        sessionAttempts.delete(submittedKey);api.toast(t('세션에 전달 접수했어요'),'ok')
      }else{
        const images=await pics.images(),workspace=submitted.length===1?resolveTarget(api.snap(),submitted[0])?.workspace:null
        controlMessage(api.snap(),submitted,submittedText)
        await api.call('pod.control.send',{text:submittedText,images,scope:{targets:submitted,displayText:kind==='briefing'?t('작업 맥락을 정리해줘'):submittedText,kind,sourceVersion:workspace?workFingerprint(workspace):''}})
      }
      fly(area.getBoundingClientRect(), head.getBoundingClientRect(), said)
      if (currentDraftKey() === submittedKey) { area.value = ''; pics.clear() }
      else {
        for (const image of drafts.get(submittedKey)?.images ?? []) URL.revokeObjectURL(image.thumb)
        drafts.delete(submittedKey)
      }
      stick = true
    } catch (error) {
      sendError=typeof (error as any)?.message==='string'?(error as any).message:t('요청이 실패했습니다')
      errorNotice.textContent=tt(sendError);errorNotice.hidden=false
      if (error instanceof MissingControlTargetError) api.toast(t('선택한 대상을 찾을 수 없어요. 다시 선택해 주세요.'), 'err')
      if (error instanceof ControlMessageTooLongError) api.toast(t('내용이 너무 길어요. 대상이나 메시지를 줄여 주세요.'), 'err')
    } finally {
      sending = false
      sendingKey = null
      syncSend()
      refreshFocusIfNeeded()
    }
  }
  send.addEventListener('click', () => void submit())
  // Enter 로 보내고 Shift+Enter 로 줄을 바꾼다. 한글 조합 중의 Enter 는 조합 확정이라 보내지 않는다.
  area.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && ev.keyCode !== 229) {
      ev.preventDefault()
      void submit()
    } else if (ev.key === 'Escape') area.blur()
  })

  /* ---------- 대화 ---------- */
  let sig = ''
  let stick = true
  const openGroups = new Set<string>()
  let recordBody:HTMLElement|null=null,recordSelection:string|null=null,recordSig=''
  const records=()=>controlRecords(view.items,view.turns??[],view.watch?.notes??[])
  const recordContent=(record:ControlRecord)=>h('div',{class:'control-record-content'},
    record.label?h('small',{class:'muted'},tt(record.label)):null,
    record.prompt?h('div',{class:'record-prompt'},markdown(record.prompt)):null,
    record.answer?markdown(record.answer):null,
    ...renderChat(record.items.filter(item=>item.k==='note'),{working:false,workingSince:0,truncated:false,showDurations:false,open:openGroups,onLink:u=>api.openUrl(u)}),
    record.items.some(item=>item.k==='tool')?h('details',{class:'record-tools'},h('summary',null,t('도구 기록')),...renderChat(record.items.filter(item=>item.k==='tool'),{working:false,workingSince:0,truncated:false,showDurations:false,open:openGroups,onLink:u=>api.openUrl(u)})):null)
  function renderRecords():void{
    if(!recordBody?.isConnected)return
    const list=records(),signature=JSON.stringify([recordSelection,list]);if(signature===recordSig)return;recordSig=signature
    const scroll=recordBody.scrollTop,selected=list.find(record=>record.id===recordSelection)
    recordBody.replaceChildren(...(selected?[
      h('button',{class:'quiet records-back',type:'button',onClick:()=>{recordSelection=null;recordSig='';renderRecords();recordBody?.querySelector<HTMLButtonElement>('.record-row')?.focus()}},'← ',t('기록')),
      h('small',{class:'record-time'},new Date(selected.at).toLocaleString()),recordContent(selected)
    ]:list.map(record=>h('button',{class:'record-row',type:'button','data-record-key':record.id,onClick:()=>{recordSelection=record.id;recordSig='';renderRecords();recordBody?.querySelector<HTMLButtonElement>('.records-back')?.focus()}},
      h('span',{class:'record-time'},new Date(record.at).toLocaleString(),h('small',null,record.kind==='briefing'?t('브리핑'):record.kind==='topics'?t('주제 분류'):t('대화'))),
      h('strong',null,contextExcerpt(record.prompt||record.answer||record.label,100)),record.prompt&&record.answer?h('span',null,contextExcerpt(record.answer,160)):null))))
    recordBody.scrollTop=scroll
  }
  function showRecords(id:string|null=null):void{
    recordSelection=id;recordSig='';recordBody=h('div',{class:'control-record-list'})
    openSheet({title:t('기록'),className:'control-records-sheet',body:[recordBody],footerHint:false,submitLabel:t('닫기'),onSubmit:()=>{}})
    renderRecords()
  }
  chatBox.addEventListener('scroll', () => {
    stick = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 40
  })

  function renderChatBox(): void {
    renderRecords()
    const list=records();recordsButton.disabled=!list.length;recordsButton.hidden=!list.length
    if (!open) return
    const kind=view.turns?.find(turn=>turn.id===view.requestId)?.kind
    const busy=view.busy&&kind!=='watch'&&kind!=='topics'
    const latest=recentControlRecord(list)
    const next = JSON.stringify([latest,view.live,busy,view.error,Math.floor(Date.now()/60_000)])
    if (next === sig) return
    sig = next
    chatInner.replaceChildren()
    if(busy)chatInner.append(h('div',{class:'control-response working',role:'status'},h('span',null,t('답하는 중')),view.live?h('span',null,contextExcerpt(view.live,220)):null))
    else if(latest?.answer)chatInner.append(h('button',{type:'button',class:'control-response',title:t('답변 전체'),onClick:()=>showRecords(latest.id)},h('span',null,contextExcerpt(latest.answer,220)),h('small',null,agoFull(latest.at)),icon('chevron')))
    chatBox.hidden=!chatInner.childElementCount
  }

  /* ---------- 그리기 ---------- */
  async function checkWatch(manual=false):Promise<void> {
    if(api.history?.())return
    const settings=view.watch?.settings
    if(checkingWatch || view.busy || sending || changingProvider || view.watch?.saving) return
    if(!manual && (!settings || !settings.intervalMinutes && !settings.changes || document.visibilityState==='hidden' || area.value.trim() || pics.count())) return
    if(view.provider!=='claude' && view.provider!=='codex') return
    checkingWatch=true
    if(manual) {hideHover();setOpen(true)}
    try {
      const scope=manual || settings?.scopeMode==='current' ? api.watchScope() : {repoId:null,topicKey:null}
      const result=await api.call<{started:boolean;reason:string}>('pod.control.watch.check',{scope,manual,language:currentLang()},!manual)
      if(manual && !result.started && result.reason==='busy') api.toast(t('관제가 답하는 중입니다'),'err')
    } catch {} finally {checkingWatch=false;update()}
  }

  function watchSettings():HTMLElement {
    const settings=view.watch?.settings??{intervalMinutes:0,changes:false,scopeMode:'all'}
    const periodic=h('input',{type:'checkbox'}) as HTMLInputElement
    periodic.checked=settings.intervalMinutes>0
    const interval=h('input',{type:'number',min:1,max:240,'aria-label':t('브리핑 간격(분)')}) as HTMLInputElement
    interval.value=String(settings.intervalMinutes||15);interval.disabled=!periodic.checked
    periodic.addEventListener('change',()=>{interval.disabled=!periodic.checked})
    const changes=h('input',{type:'checkbox'}) as HTMLInputElement
    changes.checked=settings.changes
    const scope=h('select',{'aria-label':t('자동 브리핑 범위')},h('option',{value:'all'},t('전체 프로젝트')),h('option',{value:'current'},t('현재 보는 범위'))) as HTMLSelectElement
    scope.value=settings.scopeMode
    const error=h('small',{class:'settings-save-error',role:'status'})
    const save=h('button',{type:'button',class:'pill-btn watch-save',onClick:async()=>{
      if(save.disabled||api.history?.())return
      save.disabled=true;error.textContent=''
      try {
        const minutes=periodic.checked?Number(interval.value):0
        if(!Number.isInteger(minutes)||periodic.checked&&(minutes<1||minutes>240))throw new Error(t('브리핑 간격은 1~240분으로 입력하세요'))
        const next=await api.call<WatchSettings>('pod.control.watch.configure',{intervalMinutes:minutes,changes:changes.checked,scopeMode:scope.value})
        view.watch={settings:next,notes:view.watch?.notes??[],error:view.watch?.error??null,saving:false}
        error.textContent=t('저장했습니다');update();void checkWatch()
      }catch(e){error.textContent=e instanceof Error?e.message:t('요청이 실패했습니다')}
      finally{save.disabled=!!api.history?.()}
    }},t('브리핑 설정 저장')) as HTMLButtonElement
    const fields=h('fieldset',{class:'settings-watch',disabled:!!api.history?.()},
      h('label',{class:'watch-setting'},periodic,t('정기 브리핑')),
      h('label',{class:'watch-setting'},t('브리핑 간격(분)'),interval),
      h('label',{class:'watch-setting'},changes,t('중요한 변화 알림')),
      h('label',{class:'watch-setting'},t('자동 브리핑 범위'),scope),save,error)
    return h('details',{class:'settings-watch-details'},h('summary',null,t('자동 브리핑')),fields)
  }

  let headSig = ''
  let agentChoices: ControlAgentOption[] = CONTROL_AGENTS.map(agent => ({ id: agent.id, label: agent.label, mode: agent.id === 'claude' || agent.id === 'codex' ? 'embedded' : 'terminal', detected: false }))
  // macOS/WKWebView 기본 select 팝업은 iframe 밖의 잘못된 좌표에 뜰 수 있어 패널 메뉴를 쓴다.
  const providerSelect = h('button', { type: 'button', class: 'dk-agent-select', title: t('관제 에이전트'), 'aria-label': t('관제 에이전트'), 'aria-haspopup': 'menu', 'aria-expanded': 'false' }) as HTMLButtonElement
  const providerError = h('p',{class:'settings-save-error settings-provider-error',role:'alert'})
  function renderAgentOptions(): void {
    const selected = agentChoices.find(agent => agent.id === (view.provider ?? 'claude'))
    providerSelect.replaceChildren(h('span', { class: 'dk-agent-label' }, selected?.label ?? view.provider ?? 'Claude'), icon('chevron'))
  }
  async function chooseAgent(provider: ControlProvider): Promise<void> {
    if(api.history?.())return
    if (changingProvider || sending || view.busy || (view.provider ?? 'claude') === provider) return
    changingProvider = true
    providerError.textContent=''
    syncSend()
    update()
    try { receive(await api.call<ControlView>('pod.control.provider', { provider },true)) }
    catch {providerError.textContent=t('관제 에이전트를 바꾸지 못했습니다.')}
    finally { changingProvider = false; update() }
  }
  providerSelect.addEventListener('click', () => {
    if (providerSelect.classList.contains('menu-open')) return closeMenu()
    const items: MenuItem[] = []
    for (const detected of [true, false]) {
      const group = agentChoices.filter(agent => agent.detected === detected)
      if (!group.length) continue
      items.push({ section: detected ? t('감지된 에이전트') : t('다른 Orca 에이전트') })
      for (const agent of group) items.push({
        label: agent.label, hint: agent.mode === 'embedded' ? t('패널') : t('Orca 터미널'),
        icon: agent.id === (view.provider ?? 'claude') ? 'check' : undefined,
        checked: agent.id === (view.provider ?? 'claude'), onSelect: () => void chooseAgent(agent.id)
      })
    }
    openMenu(providerSelect, items, providerSelect, { maxHeight: 360, keyboard: true })
  })
  renderAgentOptions()
  void api.call<ControlAgentOption[]>('pod.control.agents', {}, true).then(agents => {
    if (Array.isArray(agents) && agents.length) { agentChoices = agents; renderAgentOptions() }
  }).catch(() => {})
  function renderHead(): void {
    renderAgentOptions()
    providerSelect.disabled=changingProvider||sending||view.busy||!!api.history?.()
    const reading=el.classList.contains('reading')
    const key=JSON.stringify([!!api.history?.(),view.provider,view.busy,!!view.items.length,view.sessionId,view.terminal,changingProvider,sending,checkingWatch,view.watch?.saving,open,reading,focusMode,view.topicPlan])
    if(key===headSig)return
    headSig=key
    fill(head,
      view.busy?h('span',{class:'dk-running',role:'status'},t('작업 중')):null,
      h('span',{class:'spacer'}),
      view.busy?h('button',{class:'key danger',disabled:!!api.history?.(),onClick:()=>void api.call('pod.control.stop',{}).then(()=>api.toast(t('중단했습니다')))},t('중단')):null,
      h('div',{class:'dk-actions'},
        h('button',{class:'icon-btn dk-more',title:t('관제 메뉴'),'aria-label':t('관제 메뉴'),'aria-haspopup':'menu','aria-expanded':'false',onClick:(event:MouseEvent)=>openMenu(event.currentTarget as Element,[
          ...(focusMode?[{label:t('업무 재정비'),icon:'layers',disabled:!!api.history?.()||sending,onSelect:()=>useControl(true)}]:[]),
          ...(view.topicPlan?[{label:t('{name} 주제 분류안 검토',{name:api.snap()?.repos.find(repo=>repo.id===view.topicPlan!.repoId)?.name??view.topicPlan.repoId}),icon:'graph',disabled:!!api.history?.(),onSelect:()=>{if(view.topicPlan)api.reviewTopics(view.topicPlan)}}]:[]),
          {label:t('지금 브리핑'),icon:'message',disabled:!!api.history?.()||view.busy||sending||changingProvider||checkingWatch||!!view.watch?.saving||view.provider!=='claude'&&view.provider!=='codex',onSelect:()=>void checkWatch(true)},
          ...(open?[{label:reading?t('크게 보기 끝내기'):t('크게 보기'),icon:reading?'restore':'expand',onSelect:()=>{el.classList.toggle('reading');update();api.onOpen(open)}}]:[]),
          ...(view.items.length||view.sessionId||view.terminal?[{label:t('새 대화'),icon:'message',disabled:!!api.history?.()||view.busy||sending||changingProvider,onSelect:()=>{if(!view.busy&&!sending&&!changingProvider)void api.call('pod.control.reset',{})}}]:[]),
          ...(view.terminal?[{label:t('Orca에서 관제 열기'),icon:'open',disabled:!!api.history?.(),onSelect:()=>void api.call('pod.control.open',{})}]:[]),
          'sep',{label:t('설정'),icon:'gear',onSelect:()=>api.openSettings()}
        ],event.currentTarget as Element,{keyboard:true})},icon('more')),
        !focusMode?h('button',{class:'icon-btn dk-fold',title:open?t('접기'):t('펼치기'),'aria-label':open?t('접기'):t('펼치기'),'aria-expanded':String(open),onClick:()=>setOpen(!open)},icon('chevron')):null))
  }

  function renderPreview(): void {
    if (open) return previewEl.replaceChildren()
    if (view.error) {
      previewEl.dataset.kind = 'prompt'
      return fill(previewEl, h('span', { class: 'dk-pk' }, icon('alert'), tt(view.error)))
    }
    previewEl.dataset.kind = 'msg'
    if (view.busy) {
      if (view.turns?.find(turn => turn.id === view.requestId)?.kind === 'topics')
        return previewEl.replaceChildren(h('span', {class:'dk-text muted'}, t('주제 정리 중…')))
      const tools = view.items.filter((i) => i.k === 'tool' && i.at >= view.since)
      const lastTool = tools[tools.length - 1]
      if (view.live) return previewEl.replaceChildren(h('span', { class: 'dk-text' }, clip(view.live.replace(/\s+/g, ' ').slice(-240), 240)))
      if (lastTool && lastTool.k === 'tool')
        return previewEl.replaceChildren(h('span', { class: 'dk-tool' }, lastTool.name), h('span', { class: 'dk-text' }, lastTool.detail))
      return previewEl.replaceChildren(h('span', { class: 'dk-text muted' }, t('생각 중')))
    }
    const lastText = [...view.items,...(view.watch?.notes??[]).map(note=>({k:'text' as const,text:note.answer,at:note.at,requestId:note.id}))].sort((a,b)=>a.at-b.at).reverse().find((i) => i.k === 'text')
    const turn = lastText && turnForItem(lastText, view.turns ?? [])
    if (turn?.kind === 'topics') return previewEl.replaceChildren(h('span', {class:'dk-text'},
      turn.id === view.requestId && view.topicError ? tt(view.topicError) : turn.status === 'complete' ? t('주제 분류안이 준비됐어요.') : t('주제 정리를 마치지 못했어요.')))
    if (lastText && lastText.k === 'text') previewEl.replaceChildren(h('span', { class: 'dk-text' }, clip(lastText.text.replace(/\s+/g, ' '), 240)))
    else previewEl.replaceChildren()
  }

  async function organize(repoId: string): Promise<void> {
    if(api.history?.())return
    if (sending || changingProvider || view.busy) { api.toast(t('관제가 답하는 중입니다'), 'err'); return }
    hideHover()
    setOpen(true)
    sending = true
    sendingKey = null
    syncSend()
    update()
    try {
      await api.call('pod.control.send', {text:t('현재 프로젝트의 주제와 하위 주제를 정리해줘'), scope:{kind:'topics',repoId,targets:[]}})
    } catch {} finally { sending = false; syncSend(); update() }
  }

  let contextSig = ''
  function renderContext(): void {
    const history=api.history?.()
    if(history) {
      if(contextSig===history.key)return
      const opened=new Set([...contextBox.querySelectorAll<HTMLDetailsElement>('details[open]')].map(d=>d.dataset.eventId))
      const scroll=contextBox.scrollTop
      contextSig=history.key;contextBox.replaceChildren(history.content())
      for(const d of contextBox.querySelectorAll<HTMLDetailsElement>('details'))if(opened.has(d.dataset.eventId))d.open=true
      contextBox.scrollTop=scroll
      return
    }
    const resolved = targets.length === 1 ? resolveTarget(api.snap(), targets[0]) : null
    const w = resolved?.workspace
    const a = resolved?.agent
    const recent = latestBriefing(view.turns ?? [], targets)
    const saved = briefings.get(scopeKey(targets))
    const brief = recent && (!saved || (recent.endedAt ?? 0) >= (saved.endedAt ?? 0)) ? recent : saved
    const memory = w ? api.memory(w.id) : undefined
    const next = JSON.stringify([focusMode,api.watchScope(),scopeKey(targets), w && workFingerprint(w),w&&api.priority(w), memory, brief, view.busy, view.provider, view.memoryError, view.topicPlan, view.topicError,view.watch?.error,api.snap()?.repos.map(repo=>[repo.id,repo.name])])
    if (next === contextSig) return
    contextSig = next
    const wasOpen = contextBox.querySelector('details')?.open
    const scroll = contextBox.dataset.scope === scopeKey(targets) ? contextBox.scrollTop : 0
    const source = w ? h('button', { class: 'mini-btn dk-source', onClick: () => api.source(w, a) }, icon('book'), t('원문 보기')) : null
    const nodes: (HTMLElement | null)[] = []
    if (!focusMode && targets.length === 1 && !w) {
      nodes.push(h('p', { class: 'muted' }, t('선택한 대상을 찾을 수 없어요. 다시 선택해 주세요.')))
    } else if (!focusMode && w) {
      const priority=api.priority(w)
      nodes.push(h('div', { class: 'dk-context-head' },h('div',{class:'dk-priority-title'},priority?priorityBadge(priority,anchor=>api.editPriority(w,anchor)):null,h('strong', null, a?.title || w.name)), source))
      if(priority)nodes.push(h('small',{class:'dk-priority-reason'},tt(priority.reason)))
      if (brief) {
        const details = h('details', { class: 'dk-briefing' },
          h('summary', null, clip(brief.answer.replace(/[#*`]/g, '').replace(/\s+/g, ' '), 190)), markdown(brief.answer)) as HTMLDetailsElement
        details.open = wasOpen ?? false
        nodes.push(details, h('small', { class: 'muted' }, t('브리핑 {when}', { when: agoFull(brief.endedAt ?? brief.startedAt) }), brief.sourceVersion !== workFingerprint(w) ? t(' · 이후 변경이 있어요') : ''))
      } else {
        if (memory?.goal || w.comment) nodes.push(h('p', { class: 'dk-context-note' }, clip(memory?.goal || w.comment, 300)))
        if (memory?.note) nodes.push(h('p', { class: 'muted' }, clip(memory.note, 240)))
        if (w.pr) nodes.push(h('p', { class: 'dk-context-meta' }, `PR #${w.pr.number} · ${w.pr.state} · ${w.pr.checks ?? ''}`))
        const questions = (a ? [a] : w.agents).flatMap(agent => agent.state === 'waiting' && agent.tool?.name === 'AskUserQuestion' ? readQuestions(agent.tool.input) : [])
        if (questions.length) nodes.push(h('p', { class: 'dk-context-question' }, questions.map(q => q.question).join(' / ')))
        else if (memory?.nextStep) nodes.push(h('p', { class: 'dk-context-question' }, memory.nextStep))
      }
      const requestBrief = h('button', { class: 'pill-btn dk-request-brief', title: view.provider !== 'claude' && view.provider !== 'codex' ? t('조회 전용 맥락 정리는 Claude 또는 Codex 관제에서 사용할 수 있어요.') : undefined, disabled: view.busy || sending || changingProvider || !!area.value.trim() || pics.count() > 0 || view.provider !== 'claude' && view.provider !== 'codex', onClick: () => {
        area.value = t('선택한 작업과 세션의 읽을 수 있는 기록을 확인하고, 목적과 제약, 중요한 결정과 이유, 현재 확인된 결과, 남은 판단과 다음 행동을 짧게 정리해줘. 출처와 읽지 못한 범위를 밝혀줘. 최근 발언을 최초 목표로 추정하거나 완료 주장을 검증 결과로 바꾸지 마. 이번 요청은 조회만 하고 세션에 지시를 보내지 마.')
        syncSend()
        void submit('briefing')
      } }, icon('message'), brief ? t('브리핑 갱신') : t('맥락 정리')) as HTMLButtonElement
      nodes.push(h('div', { class: 'dk-context-actions' }, requestBrief,
        h('button', { class: 'mini-btn', onClick: () => { if (area.readOnly) return; area.value = t('이 작업에서 왜 이 방향으로 결정했는지 근거와 함께 설명해줘.'); syncSend(); area.focus() } }, t('결정 배경 질문'))))
    }
    if (view.topicError) nodes.unshift(h('p', {class:'dk-topic-error'}, tt(view.topicError)))
    if (view.watch?.error) nodes.unshift(h('p',{class:'dk-watch-error'},tt(view.watch.error)))
    if (view.memoryError) nodes.push(h('p', { class: 'dk-memory-error' }, t('브리핑을 보관하지 못했어요. 다시 열면 이번 결과가 없을 수 있어요.')))
    contextBox.replaceChildren(...nodes.filter((node): node is HTMLElement => !!node))
    contextBox.dataset.scope = scopeKey(targets)
    contextBox.scrollTop = scroll
  }

  function update(): void {
    el.classList.toggle('open', open)
    el.dataset.history=String(!!api.history?.())
    el.dataset.state = view.busy ? 'working' : ''
    errorNotice.textContent=tt(view.error||sendError)
    errorNotice.hidden=!errorNotice.textContent
    el.dataset.empty = String(api.history?.()?!!api.history()?.empty:!view.items.length && !view.watch?.notes?.length && !view.live && !view.busy)
    // 받은 대화 항목이 이상해도 관제 줄이 멈추지 않게 한다.
    try {
      reconcileFocusTarget()
      renderHead()
      renderTargets()
      renderAttention()
      renderContext()
      renderPreview()
      renderChatBox()
    } catch {
      sig = ''
    }
    syncSend()
  }

  let lastError: string | null = null
  function receive(v: ControlView): void {
    const wasBusy = view.busy
    // 모양이 다른 값이 와도 화면 갱신이 깨지지 않게 기본값으로 채운다.
    view = { ...EMPTY, ...(v && typeof v === 'object' ? v : {}), items: Array.isArray(v?.items) ? v.items : [] }
    for (const turn of view.turns ?? []) {
      if (turn.kind !== 'briefing' || turn.status !== 'complete' || !turn.answer) continue
      const key = scopeKey(turn.targets)
      const previous = briefings.get(key)
      if (!previous || (turn.endedAt ?? 0) >= (previous.endedAt ?? 0)) briefings.set(key, turn)
    }
    if (view.error && view.error !== lastError && view.turns?.find(turn=>turn.id===view.requestId)?.kind!=='watch') api.toast(tt(view.error), 'err')
    lastError = view.error
    update()
    // 답을 마치면 접혀 있어도 살짝 흔들어 알린다.
    if (wasBusy && !view.busy && !open) shake(el)
    void checkWatch()
  }

  queueMicrotask(update)
  void api
    .call<ControlView>('pod.control.view', {}, true)
    .then(receive)
    .catch(() => {})

  return {
    el,
    update,
    receive,
    receiveAttention,
    focusWork:(target:ControlTarget)=>changeFocusTarget(target),
    receiveReminders,
    refreshAttentionScope:()=>receiveAttention(allAttention),
    focus: () => {
      if (el.classList.contains('off')) return
      area.focus()
    },
    organize,
    show:()=>setOpen(true),
    observeWatch:()=>void checkWatch(),
    reminderSettings,
    settings:()=>h('div',{class:'settings-control'},h('label',{class:'settings-row'},h('span',null,t('관제 에이전트')),providerSelect),providerError,watchSettings()),
    observeAttention:()=>void observeAttention(),
    setFocusMode:(active:boolean)=>{
      if(focusMode===active)return
      const saved={text:area.value,images:pics.take()},previous=currentDraftKey()
      if(saved.text||saved.images.length)drafts.set(previous,saved)
      else drafts.delete(previous)
      focusMode=active
      const restored=drafts.get(currentDraftKey());drafts.delete(currentDraftKey())
      area.value=restored?.text??'';pics.restore(restored?.images??[])
      el.classList.toggle('focus-control',active)
      if(active&&!open)setOpen(true)
      syncSend();renderAttention()
      if(active)void observeAttention()
    },
    canOrganize: () => !sending && !changingProvider && !view.busy && (view.provider === 'claude' || view.provider === 'codex'),
    busy: () => sending || changingProvider || view.busy,
    selection: () => targets.length === 1 ? targets[0] : null,
    select(w: WorkspaceView, a?: AgentView) {
      hideHover()
      changeTargets([{ workspaceId: w.id, sessionKey: a?.key ?? null }], true)
    },
    insert(w: WorkspaceView, a?: AgentView) {
      changeTargets(addTarget(targets, { workspaceId: w.id, sessionKey: a?.key ?? null }), true)
    }

  }
}
