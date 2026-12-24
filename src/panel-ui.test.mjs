// 실제 앱·브라우저·캡처 없이, Node 안의 DOM 모형과 가상 요청으로 사용자 흐름을 검증한다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { WORK_JOURNAL_KEY, readWorkJournal, readWorkMemory } from './work-memory';
import { ProgressRepository } from './progress';
import { PriorityRepository } from './work-priority';
import { ReminderRepository, REMINDERS_KEY } from './reminders';
import { InboxRepository } from './inbox';
import { GamesRepository,gameJobId } from './games';
import {workFingerprint} from './work-memory';
import { dashboardQuery, paginateDashboard } from './dashboard';
const panelCode = execFileSync('bun', ['build', 'src/panel/app.ts', '--target=browser'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
const w = {
    id: 'example-work', workspaceId: 'example', name: 'Example task', branch: 'example', repoId: 'example-repo', repo: 'Example',
    path: '/fictional/example', status: 'in-progress', parentId: null, childIds: [], isMain: false, pinned: false, unread: false,
    activity: 'active', lastActivityAt: 20, liveTerminals: 0, terminals: [], topic: null, pr: null, comment: '',
    agents: [{ key: 'fictional-session', type: 'claude', state: 'waiting', title: 'Example session', prompt: 'Review the options.',
            lastMessage: 'The deployment is not verified.', tool: { name: 'AskUserQuestion', input: '{"questions":[{"question":"Choose an approach","options":[{"label":"Small change"}]}]}' },
            since: 10, updatedAt: 20, subagents: 0, surface: 'chat', terminal: null, interrupted: false }]
};
const snapshot = () => ({ at: 20, repos: [{ id: w.repoId, name: w.repo, topics: [], workspaceIds: [w.id] }], workspaces: { [w.id]: structuredClone(w) }, statuses: ['in-progress'] });
const wait = async (predicate) => {
    for (let i = 0; i < 100; i++) {
        if (predicate())
            return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('Fictional DOM update timed out');
};
async function fixture(lang = 'en', initial = {}, initialSnapshot = snapshot()) {
    const window = new Window({ url: 'https://pod-fixture.invalid', settings: { enableJavaScriptEvaluation: true, disableCSSFileLoading: true, disableJavaScriptFileLoading: true } });
    window.document.body.innerHTML = '<div id="app"></div>';
    window.localStorage.setItem('pod.lang', lang);
    if(initial['mock-dock-open'])window.localStorage.setItem('pod.dock.open','1');
    // 자동 폴링을 돌리지 않고 테스트가 명시적으로 새 스냅샷을 전달한다.
    window.setInterval = (() => 0);
    window.HTMLCanvasElement.prototype.getContext = () => ({ measureText: text => ({ width: String(text).length * 6.5 }) });
    const events = new Map();
    const stored = structuredClone(initial);
    // Legacy flow assertions use the pre-0.7 graph surface explicitly; a blank real install defaults to Focus.
    if (!initial['mock-new-user']) {
        if (!stored['pod.prefs']) stored['pod.prefs'] = { view: 'graph', repo: w.repoId, lang };
        else if (!['focus','board','agents','graph','dashboard'].includes(stored['pod.prefs'].view)) stored['pod.prefs'].view = 'graph';
    }
    let attention = structuredClone(initial['mock-attention'] || { current: null, items: [], snoozed: 0, recent: [] });
    const progress=new ProgressRepository({get:async key=>structuredClone(stored[key]),set:async(key,value)=>{if(failSave)throw new Error('fictional storage failure');stored[key]=structuredClone(value)}});
    const calls = [];
    const priorities=new PriorityRepository({get:async key=>structuredClone(stored[key]),set:async(key,value)=>{if(failSave)throw new Error("fictional failure");stored[key]=structuredClone(value)}});
    let failSave = false;
    const games=new GamesRepository({get:async key=>structuredClone(stored[key]),set:async(key,value)=>{if(failSave)throw new Error('fictional storage failure');stored[key]=structuredClone(value)}});
    const reminders=new ReminderRepository({get:async key=>structuredClone(stored[key]),set:async(key,value)=>{if(failSave)throw new Error('fictional storage failure');stored[key]=structuredClone(value)}});
    const inbox=new InboxRepository({get:async key=>structuredClone(stored[key]),set:async(key,value)=>{if(failSave)throw new Error('fictional storage failure');stored[key]=structuredClone(value)}});
    let failTopicApply = false;
    let failProvider = false;
    let releaseAgents;
    let pendingSend;
    let holdSend = false;
    let rejectSend;
    let sessionReceipt = 'accepted';
    let savedImages = 0;
    const controlView = {provider:'claude',items:[],live:'',busy:false,since:0,sessionId:null,error:null,turns:initial['pod.control-turns.v1'] || [],watch:initial['mock-watch'] || {settings:{intervalMinutes:0,changes:false,scopeMode:'all'},notes:[],error:null,saving:false}};
    let snap = structuredClone(initialSnapshot);
    window.orca = {
        storage: {
            get: async (key) => structuredClone(stored[key]),
            set: async (key, value) => { if (failSave)
                throw new Error('fictional storage failure'); stored[key] = structuredClone(value); }
        },
        plugin: {
            on: (name, listener) => events.set(name, listener),
            request: async (name, input) => {
                calls.push({ name, input });
                if (name === 'pod.snapshot') {
                    try {if(await progress.observe(snap))events.get('pod.progress.changed')?.({});}catch{}
                    return structuredClone(snap);
                }
                if(name==='pod.dashboard.month'){
                    if(initial['mock-dashboard-error'])throw new Error('Monthly source unavailable');
                    const q=dashboardQuery(input),records=initial['mock-dashboard-records']||[];
                    return paginateDashboard(q,records,{at:Date.now(),complete:true,errors:[],topicLimited:false},{startedAt:Date.now(),lastAt:Date.now(),partial:false,beforeCollection:false});
                }
                if(name==='pod.dashboard.machine')return {at:Date.now(),host:'fictional-host',platform:'darwin',cpu:46,cpuCount:8,memory:{total:32*1024**3,free:12*1024**3},disk:{total:512*1024**3,free:112*1024**3},battery:76,processes:[],samples:[],errors:[]};
                if(name==='pod.attention.view')return structuredClone(attention);
                if(name==='pod.reminders.view')return structuredClone(await reminders.view(snap,readWorkJournal(stored[WORK_JOURNAL_KEY])));
                if(name==='pod.reminders.change'){const result=await reminders.change(input,snap,readWorkJournal(stored[WORK_JOURNAL_KEY]));events.get('pod.reminders.changed')?.(structuredClone(result));return structuredClone(result);}
                if(name==='pod.reminders.configure'){await reminders.configure(input);const result=await reminders.view(snap,readWorkJournal(stored[WORK_JOURNAL_KEY]));events.get('pod.reminders.changed')?.(structuredClone(result));return structuredClone(result);}
                if(name==='pod.games.view'){if(initial['mock-games-pending'])return new Promise(()=>{});await games.observe(snap);return games.view();}
                if(name==='pod.games.configure'){await games.configure(input);await games.observe(snap);return games.view();}
                if(name==='pod.games.move')return games.move(input);
                if(name==='pod.games.ack')return games.acknowledge(input);
                if(name==='pod.inbox.view')return inbox.view();
                if(name==='pod.inbox.change')return inbox.change(input);
                if(name==='pod.attention.change') { const current=attention.items.find(item=>item.id===input.id); if(current) { attention.recent=[current,...attention.recent]; attention.items=attention.items.filter(item=>item.id!==current.id); attention.current=attention.items[0]||null; } return structuredClone(attention); }
                if(name==='pod.attention.reply'){
                    const accept=()=>{const current=attention.items.find(item=>item.id===input.id);attention.recent=[{...current,deliveryStatus:'accepted',signedOption:input.option},...attention.recent];attention.items=attention.items.filter(item=>item.id!==input.id);attention.current=attention.items[0]||null;events.get('pod.attention.changed')?.(structuredClone(attention));return {status:'accepted',view:structuredClone(attention)}};
                    if(holdSend)return new Promise((resolve,reject)=>{pendingSend=()=>resolve(accept());rejectSend=reject;});
                    return accept();
                }
                if(name==='pod.priority.view')return priorities.view();
                if(name==='pod.priority.set'){const result=await priorities.set(input,snap);events.get('pod.priority.changed')?.({});return result;}
                if (name === 'pod.progress.view') return progress.view(input);
                if (name === 'pod.progress.change') {await progress.change(input);events.get('pod.progress.changed')?.({});return {saved:true};}
                if (name === 'pod.control.agents')
                    return new Promise(resolve => { releaseAgents = resolve; });
                if (name === 'pod.control.view')
                    return structuredClone(controlView);
                if (name === 'pod.control.provider') {if(failProvider)throw new Error('fictional provider failure');controlView.provider=input.provider;return structuredClone(controlView);}
                if (name === 'pod.control.send' && holdSend) return new Promise((resolve,reject) => {pendingSend=resolve;rejectSend=reject;});
                if(name==='pod.session.send'){
                    const receipt=()=>({status:sessionReceipt});
                    if(holdSend)return new Promise((resolve,reject)=>{pendingSend=()=>resolve(receipt());rejectSend=reject;});
                    return receipt();
                }
                if(name==='pod.saveImage') return {path:`/tmp/fixture-image-${++savedImages}.png`};
                if (name === 'pod.applyTopicPlan') { if (failTopicApply) throw new Error('stale topic plan'); return {assigned:input.plan.assignments.length}; }
                if (name === 'pod.control.briefing') return structuredClone(initial['mock-briefing'] || null);
                if (name === 'pod.control.watch.check') return {started:false,reason:'skip'};
                if (name === 'pod.control.watch.configure') { controlView.watch.settings=structuredClone(input);return structuredClone(input); }
                if (name === 'pod.language')
                    return { default: 'en', preference: lang };
                if (name === 'pod.conversation')
                    return { ok: true, items: [{ k: 'text', at: 20, text: 'Fictional conversation body' }], truncated: false, updatedAt: 20 };
                return { ok: true, terminal: null };
            }
        },
        shell: { openExternal: () => { throw new Error('External navigation is forbidden in this fixture'); } }
    };
    window.eval(panelCode);
    await wait(() => !!window.document.querySelector('.graph-wrap, .repo, .focus-stage'));
    return {
        window, document: window.document, stored, calls,
        emit: (next) => { snap = next; events.get('pod.changed')?.(structuredClone(next));void progress.observe(next).then(changed=>{if(changed)events.get('pod.progress.changed')?.({});}).catch(()=>{}); },
        invalidate: (next) => { snap=next;events.get('pod.changed')?.({invalidated:true}); },
        progress, games,
        refreshGames:async()=>{await games.observe(snap);events.get('pod.games.changed')?.({invalidated:true});},
        control: (next) => events.get('pod.control.view')?.({...controlView,...next}),
        deferSend: () => {holdSend=true;},
        finishSend: (error) => error ? rejectSend?.(error) : pendingSend?.({status:'accepted'}),
        sessionReceipt: (value) => { sessionReceipt=value; },
        savedImages: () => savedImages,
        inbox: async (item) => { await inbox.record(item);events.get('pod.inbox.changed')?.({}); },
        failTopicApply: (value) => { failTopicApply=value; },
        failProvider: (value) => { failProvider=value; },
        fail: (value) => { failSave = value; },
        attention: (value) => { attention=structuredClone(value);events.get('pod.attention.changed')?.(structuredClone(value)); },
        invalidateAttention: (value) => { attention=structuredClone(value);events.get('pod.attention.changed')?.({invalidated:true}); },
        reminders: (value) => events.get('pod.reminders.changed')?.(structuredClone(value)),
        agents: (value) => releaseAgents?.(value),
        close: async () => { await window.happyDOM.abort(); window.close(); }
    };
}
function openSettings(f) {
    if(!f.document.querySelector('.settings-page'))f.document.querySelector('.settings-open').click();
    assert.ok(f.document.querySelector('.settings-page'));
}





function closeSettings(f) {
    if(f.document.querySelector('.menu'))f.document.dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    if(f.document.querySelector('.settings-page'))f.document.dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
}
function selectView(f,label) {
    const main=[...f.document.querySelectorAll('.main-views button')].find(button=>button.textContent===label);
    if(main){main.click();return;}
    openSettings(f);const button=[...f.document.querySelectorAll('.settings-views [role=tab]')].find(el=>el.textContent===label);
    assert.ok(button,label);button.click();closeSettings(f);
}
function selectedView(f) {
    openSettings(f);const value=f.document.querySelector('.settings-views [aria-selected=true]')?.textContent;closeSettings(f);return value;
}
function changeSetting(f,key,value) {
    openSettings(f);const input=f.document.querySelector('[data-setting="'+key+'"]');assert.ok(input,key);input.value=value;input.dispatchEvent(new f.window.Event('change'));closeSettings(f);
}
function controlAction(f,label,invoke=true) {
    f.document.querySelector('.dk-more').click();const action=[...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent===label);assert.ok(action,label);if(invoke)action.click();return action;
}
function scopeMode(f,mode) {openSettings(f);f.document.querySelector('[data-scope-mode='+mode+']').click();closeSettings(f);}
function openLegacyOverview(f) {
    f.document.querySelector('.gc').dispatchEvent(new f.window.MouseEvent('contextmenu', {bubbles:true,cancelable:true}));
    const button=[...f.document.querySelectorAll('.menu .mi')].find(b => b.textContent === (f.window.localStorage.getItem('pod.lang')==='ko'?'작업 맥락':'Context'));
    assert.ok(button, 'explicit saved-context menu exists');
    button.click();
}
test('그래프 → 맥락 → 원문 흐름과 명시 확인은 실제 전송·승인을 실행하지 않는다', async () => {
    const f = await fixture();
    try {
        assert.equal(f.document.querySelector('.gc')?.dataset.attn, 'waiting');
        openLegacyOverview(f);
        await wait(() => !!f.document.querySelector('.work-brief'));
        assert.equal(!!f.document.querySelector('.detail.inline'), true);
        assert.equal(f.document.querySelector('.s-head')?.hasAttribute('hidden'), true);
        const context = f.document.querySelector('details');
        context.setAttribute('open', '');
        assert.equal(context.textContent.includes('The deployment is not verified.'), true);
        assert.equal(context.textContent.includes('Latest reply · excerpt'), true);
        assert.equal(f.calls.some(c => c.name === 'pod.conversation'), false);
        f.document.querySelector('.brief-review button').click();
        await wait(() => !!f.stored[WORK_JOURNAL_KEY]?.[w.id]?.reviewed);
        assert.equal(f.document.querySelector('.brief-status')?.textContent, 'Question waiting');
        assert.equal(f.calls.some(c => /send|interrupt|markRead|setStatus/.test(c.name)), false);
        f.document.querySelector('.brief-context-body button').click();
        await wait(() => !!f.document.querySelector('.convo'));
        assert.equal(f.document.querySelector('.s-head')?.hasAttribute('hidden'), false);
        assert.equal(f.calls.some(c => c.name === 'pod.conversation' && c.input.key === w.agents[0].key), true);
        const conversation = f.document.querySelector('.convo');
        const next = snapshot();
        next.workspaces[w.id].agents[0].updatedAt = 500;
        f.emit(next);
        assert.equal(f.document.querySelector('.convo'), conversation);
    }
    finally {
        await f.close();
    }
});
test('브리프는 저장 후 재열어도 남고 같은 메타데이터 폴링은 카드·펼친 맥락을 유지한다', async () => {
    const f = await fixture();
    try {
        ;
        openLegacyOverview(f);
        f.document.querySelector('.brief-toolbar button').click();
        const fields = [...f.document.querySelectorAll('form textarea')];
        assert.equal(fields.length, 4);
        fields[0].value = 'Fix the example safely';
        fields[1].value = 'Review and regression tests';
        fields[2].value = 'Check the failing condition';
        fields[3].value = 'Keep existing behavior';
        f.document.querySelector('form button[type=submit]').click();
        await wait(() => !!f.stored[WORK_JOURNAL_KEY]?.[w.id]?.goal);
        const context = f.document.querySelector('details');
        context.setAttribute('open', '');
        const card = f.document.querySelector('.gc');
        const next = snapshot();
        next.at = 500;
        next.workspaces[w.id].lastActivityAt = 500;
        next.workspaces[w.id].agents[0].since = 499;
        next.workspaces[w.id].agents[0].updatedAt = 500;
        f.emit(next);
        assert.equal(f.document.querySelector('.gc'), card);
        assert.equal(f.document.querySelector('details'), context);
        assert.equal(f.document.querySelector('details')?.hasAttribute('open'), true);
        next.workspaces[w.id].agents[0].lastMessage = 'A new finding. Still unverified.';
        f.emit(next);
        assert.equal(f.document.querySelector('details')?.hasAttribute('open'), true);
        assert.equal(f.document.querySelector('details')?.textContent.includes('A new finding.'), true);
        const other = await fixture('en', f.stored);
        try {
            assert.equal(other.document.querySelector('.gc-recap')?.textContent, 'Fix the example safely');
            openLegacyOverview(other);
            assert.equal(other.document.querySelector('.work-brief')?.textContent.includes('Keep existing behavior'), true);
        }
        finally {
            await other.close();
        }
    }
    finally {
        await f.close();
    }
});
test('저장 실패는 입력 폼을 닫거나 성공 표시하지 않고 재시도할 수 있다', async () => {
    const f = await fixture();
    try {
        ;
        openLegacyOverview(f);
        f.document.querySelector('.brief-toolbar button').click();
        const goal = f.document.querySelector('form textarea');
        goal.value = 'Do not lose this draft';
        f.fail(true);
        f.document.querySelector('form button[type=submit]').click();
        await wait(() => !!f.document.querySelector('.toast.err'));
        assert.equal(!!f.document.querySelector('form'), true);
        assert.equal(goal.value, 'Do not lose this draft');
        assert.equal(f.stored[WORK_JOURNAL_KEY], undefined);
        f.fail(false);
        f.document.querySelector('form button[type=submit]').click();
        await wait(() => !!f.stored[WORK_JOURNAL_KEY]?.[w.id]?.goal);
        assert.equal(readWorkJournal(f.stored[WORK_JOURNAL_KEY])[w.id].goal, goal.value);
    }
    finally {
        await f.close();
    }
});
test('역할 강제 없이 공급자를 선택하고 감지 목록이 늦게 와도 선택을 덮어쓰지 않는다', async () => {
    const f = await fixture();
    try {
        ;
        openLegacyOverview(f);
        f.document.querySelectorAll('.brief-toolbar button')[1].click();
        const select = f.document.querySelector('form select');
        assert.equal([...select.options].some((o) => o.value === 'gemini'), true);
        select.value = 'gemini';
        f.agents([{ id: 'codex', label: 'Codex', mode: 'embedded', detected: true }]);
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.equal(select.value, 'gemini');
        f.document.querySelector('form button[type=submit]').click();
        await wait(() => f.calls.some(c => c.name === 'pod.launchAgent'));
        const launch = f.calls.find(c => c.name === 'pod.launchAgent');
        assert.equal(launch.input.agent, 'gemini');
        assert.equal(launch.input.id, w.id);
    }
    finally {
        await f.close();
    }
});
test('한국어 맥락과 특수문자 메모를 안전한 텍스트로 표시한다', async () => {
    const f = await fixture('ko', { [WORK_JOURNAL_KEY]: { [w.id]: readWorkMemory({ goal: '<img src=x onerror=alert(1)>', note: '<script>not code</script>' }) } });
    try {
        assert.equal(selectedView(f), '그래프');
        openLegacyOverview(f);
        assert.equal(f.document.querySelector('.work-brief')?.textContent.includes('<script>not code</script>'), true);
        assert.equal(f.document.querySelectorAll('.work-brief script, .work-brief img').length, 0);
        assert.equal(f.document.querySelector('.brief-context-heading')?.textContent.includes('맥락 자세히 보기'), true);
    }
    finally {
        await f.close();
    }
});

test('기존 보드 선택을 유지하고 저장한 목표·메모로도 작업을 검색한다', async () => {
    const existing = await fixture('en', { 'pod.prefs': { view: 'board', repo: w.repoId, lang: 'en' } });
    try {
        assert.equal(selectedView(existing), 'Board');
        assert.equal(existing.document.querySelector('.graph-wrap'), null);
    } finally { await existing.close(); }
    const f = await fixture('en', { [WORK_JOURNAL_KEY]: { [w.id]: readWorkMemory({ goal: 'Improve the compass', note: 'Keep the amber marker' }) } });
    try {
        const input = f.document.querySelector('.search input');
        input.value = 'amber marker';
        input.dispatchEvent(new f.window.Event('input'));
        assert.equal(f.document.querySelectorAll('.gc').length, 1);
        input.value = 'unrelated search';
        input.dispatchEvent(new f.window.Event('input'));
        assert.equal(f.document.querySelectorAll('.gc').length, 0);
        assert.equal(f.document.querySelectorAll('.g-ws').length, 0);
    } finally { await f.close(); }
});

test('퀘스트 설정은 그래프로 옮기고 저장한 배치·기억은 보존한다', async () => {
    const positions = { '["topic","example-repo","example-work"]': { x: 45, y: -90 } };
    const f = await fixture('en', { 'pod.prefs': { view: 'quests', repo: w.repoId, lang: 'en', graphPositions: positions }, [WORK_JOURNAL_KEY]: { [w.id]: readWorkMemory({ goal: 'Keep this objective', nextStep: 'Inspect the next condition' }) } });
    try {
        assert.equal(selectedView(f), 'Graph');
        openSettings(f);assert.equal(f.document.querySelectorAll('.settings-views [role=tab]').length, 5);closeSettings(f);
        assert.equal(f.document.querySelector('.gc-recap')?.textContent, 'Keep this objective');
        assert.equal(f.document.querySelector('.gc-next')?.textContent, 'Inspect the next condition');
        assert.deepEqual(f.stored['pod.prefs'].graphPositions, positions);
        openLegacyOverview(f);
        assert.equal(!!f.document.querySelector('.detail.inline.context-mode'), true);
        assert.equal(!!f.document.querySelector('.graph-wrap'), true);
        assert.equal(f.document.querySelector('.brief-emblem'), null);
    } finally { await f.close(); }
});

test('확인 필요 탐색은 접힌 카드로 이동하고 위치나 실제 세션을 변경하지 않는다', async () => {
    const f = await fixture('en', { 'pod.prefs': { view: 'graph', lang: 'en', repo: w.repoId, graphSections: { 'example-repo:s:in-progress': 'closed' } } });
    try {
        assert.equal(f.document.querySelectorAll('.gc').length, 0);
        const next = f.document.querySelector('.g-attention');
        assert.equal(next.textContent, 'Needs you 1');
        next.click();
        assert.equal(f.document.querySelectorAll('.gc').length, 1);
        assert.equal(!!f.document.querySelector('.g-ws.selected'), true);
        assert.equal(f.calls.some(call => /focusAgent|launchAgent|send|setStatus/.test(call.name)), false);
        await wait(()=>!!f.stored['pod.prefs'].graphPositions);
        assert.equal(f.stored['pod.prefs'].graphPositions && Object.keys(f.stored['pod.prefs'].graphPositions).length, 0);
    } finally { await f.close(); }
});

test('맥락을 접고 펼쳐도 본문·스크롤·펼친 출처를 유지하고 폴링이 접기를 해제하지 않는다', async () => {
    const f = await fixture();
    try {
        openLegacyOverview(f);
        const box = f.document.querySelector('.work-brief');
        const context = box.querySelector('details');
        context.setAttribute('open', '');
        box.scrollTop = 80;
        f.document.querySelector('.d-minimize').click();
        assert.equal(f.document.querySelector('.detail')?.classList.contains('minimized'), true);
        assert.equal(f.document.querySelector('.d-minimize')?.getAttribute('aria-expanded'), 'false');
        const next = snapshot();
        next.workspaces[w.id].agents[0].updatedAt = 100;
        f.emit(next);
        assert.equal(f.document.querySelector('.detail')?.classList.contains('minimized'), true);
        f.document.querySelector('.d-minimize').click();
        assert.equal(f.document.querySelector('.detail')?.classList.contains('minimized'), false);
        assert.equal(f.document.querySelector('.work-brief'), box);
        assert.equal(box.scrollTop, 80);
        assert.equal(context.hasAttribute('open'), true);
        assert.equal(f.calls.some(call => /focusAgent|launchAgent|send|setStatus/.test(call.name)), false);
    } finally { await f.close(); }
});


test('작업·세션 선택은 관제의 범위를 바꾸며 원문·전송·새 에이전트를 자동 실행하지 않는다', async () => {
    const f=await fixture();
    try {
        f.document.querySelector('.gc-head').click();
        assert.equal(f.document.querySelector('.detail'),null);
        assert.ok(f.document.querySelector('.control.open'));
        assert.ok(f.document.querySelector('.dk-target').textContent.includes(w.name));
        assert.ok(f.document.querySelector('.dk-context-question').textContent.includes('Choose an approach'));
        f.document.querySelector('.gc-sess').click();
        assert.ok(f.document.querySelector('.dk-target').textContent.includes('Example session'));
        assert.ok(f.document.querySelector('.g-ws.selected'));
        assert.equal(f.calls.some(c=>/send|conversation|launchAgent|focusAgent|setStatus/.test(c.name)),false);
        f.document.querySelector('.dk-source').click();
        await wait(()=>f.calls.some(c=>c.name==='pod.conversation'));
        assert.ok(f.document.querySelector('.dk-target').textContent.includes('Example session'));
    } finally {await f.close();}
});

test('대상별 초안과 전송 중 범위를 보존하고 늦은 답변이 현재 선택을 바꾸지 않는다', async () => {
    const f=await fixture();
    try {
        const next=snapshot();
        const other=structuredClone(w);other.id='other-work';other.name='Other task';other.agents[0].key='other-session';
        next.workspaces[other.id]=other;next.repos[0].workspaceIds.push(other.id);f.emit(next);
        const select=id=>f.document.querySelector('[data-work="'+id+'"] .gc-head').click();
        const input=()=>f.document.querySelector('.dk-composer textarea');
        select(w.id);input().value='Draft for A';input().dispatchEvent(new f.window.Event('input'));
        select(other.id);assert.equal(input().value,'');
        input().value='Draft for B';input().dispatchEvent(new f.window.Event('input'));
        select(w.id);assert.equal(input().value,'Draft for A');
        f.deferSend();f.document.querySelector('.dk-composer .send').click();
        await wait(()=>f.calls.some(c=>c.name==='pod.control.send'));
        const sent=f.calls.find(c=>c.name==='pod.control.send').input;
        select(other.id);assert.equal(input().value,'Draft for B');
        assert.equal(sent.scope.targets[0].workspaceId,w.id);
        assert.ok(sent.text.endsWith('Draft for A'));
        f.finishSend();await new Promise(resolve=>setTimeout(resolve,0));
        assert.equal(input().value,'Draft for B');
        f.control({rev:3,items:[{k:'user',text:sent.text,at:1,images:0,requestId:'a-request'},{k:'text',text:'A reply',at:2,requestId:'a-request'}],turns:[{id:'a-request',label:'Example / A work',displayText:'Draft for A',text:sent.text,status:'complete',kind:'message',startedAt:1,endedAt:2,answer:'A reply'}]});
        assert.ok(f.document.querySelector('.dk-target').textContent.includes(other.name));
        f.document.querySelector('.dk-records').click();f.document.querySelector('.record-row').click();
        assert.ok(f.document.querySelector('.control-record-content').textContent.includes('A work'));
        assert.equal(f.document.querySelector('.record-prompt').textContent.trim(),'Draft for A');
        assert.equal(input().value,'Draft for B');
    } finally {await f.close();}
});

test('실패한 전송은 원래 초안을 남기고 사라진 세션을 다른 대상에게 보내지 않는다', async () => {
    const f=await fixture();
    try {
        f.document.querySelector('.gc-sess').click();
        const input=f.document.querySelector('.dk-composer textarea');
        input.value='Keep this message';input.dispatchEvent(new f.window.Event('input'));
        f.deferSend();f.document.querySelector('.dk-composer .send').click();
        await wait(()=>f.calls.some(c=>c.name==='pod.control.send'));
        f.finishSend(new Error('fixture failure'));await new Promise(resolve=>setTimeout(resolve,0));
        assert.equal(input.value,'Keep this message');
        const next=snapshot();next.workspaces[w.id].agents=[];f.emit(next);
        const before=f.calls.filter(c=>c.name==='pod.control.send').length;
        f.document.querySelector('.dk-composer .send').click();await new Promise(resolve=>setTimeout(resolve,0));
        assert.equal(f.calls.filter(c=>c.name==='pod.control.send').length,before);
        assert.equal(input.value,'Keep this message');
    } finally {await f.close();}
});

test('브리핑 요청은 명시 클릭으로만 시작하고 별도 보관된 브리핑은 재열기와 변경 감지에 사용한다', async () => {
    const f=await fixture();
    try {
        f.document.querySelector('.gc-head').click();
        assert.equal(f.calls.some(c=>c.name==='pod.control.send'),false);
        f.document.querySelector('.dk-request-brief').click();
        await wait(()=>f.calls.some(c=>c.name==='pod.control.send'));
        const sent=f.calls.find(c=>c.name==='pod.control.send').input;
        assert.equal(sent.scope.kind,'briefing');
        assert.equal(sent.scope.targets[0].workspaceId,w.id);
        assert.equal(sent.scope.displayText,'Prepare a briefing for this work');
        const saved={id:'saved-brief',provider:'claude',targets:sent.scope.targets,label:'Example task',text:sent.text,displayText:'Brief',kind:'briefing',startedAt:1,endedAt:2,status:'complete',answer:'Goal: review the choices. Next: choose the small change.',sourceVersion:sent.scope.sourceVersion};
        const other=await fixture('en',{'pod.control-turns.v1':[saved]});
        try {
            other.document.querySelector('.gc-head').click();
            assert.ok(other.document.querySelector('.dk-briefing').textContent.includes('choose the small change'));
            assert.equal(other.calls.some(c=>c.name==='pod.control.send'),false);
            const next=snapshot();next.workspaces[w.id].comment='New decision';other.emit(next);
            assert.ok(other.document.querySelector('.dk-context').textContent.includes('Changes since'));
        }finally{await other.close();}
    } finally {await f.close();}
});

test('최근 관제 이력이 비어도 작업별 보관 브리핑을 조회하며 새 모델 요청을 실행하지 않는다', async () => {
    const targets=[{workspaceId:w.id,sessionKey:null}];
    const saved={id:'independent-cache',provider:'claude',targets,label:'Example task',text:'Read',displayText:'Brief',kind:'briefing',startedAt:1,endedAt:2,status:'complete',answer:'The durable decision remains available.',sourceVersion:'old'};
    const f=await fixture('en',{'mock-briefing':saved});
    try {
        f.document.querySelector('.gc-head').click();
        await wait(()=>f.document.querySelector('.dk-briefing')?.textContent.includes('durable decision'));
        assert.equal(f.calls.some(c=>c.name==='pod.control.send'),false);
        const context=f.document.querySelector('.dk-context');
        context.querySelector('details').open=true;context.scrollTop=60;
        f.document.querySelector('.dk-fold').click();
        const next=snapshot();next.workspaces[w.id].agents[0].updatedAt=99;f.emit(next);
        assert.equal(f.document.querySelector('.control').classList.contains('open'),false);
        f.document.querySelector('.dk-fold').click();
        assert.equal(f.document.querySelector('.dk-context details').open,true);
        assert.equal(context.scrollTop,60);
    } finally {await f.close();}
});

test('관제 전체 읽기에서 원문을 열면 지도 영역을 복원하고 현재 대상을 유지한다', async () => {
    const f=await fixture();
    try {
        f.document.querySelector('.gc-sess').click();
        controlAction(f,'Expand');
        assert.ok(f.document.querySelector('.workspace-shell.control-full'));
        f.document.querySelector('.dk-source').click();
        await wait(()=>!!f.document.querySelector('.detail'));
        assert.equal(f.document.querySelector('.workspace-shell.control-full'),null);
        assert.ok(f.document.querySelector('.dk-target').textContent.includes('Example session'));
        assert.equal(f.calls.some(c=>/control.send|launchAgent/.test(c.name)),false);
    } finally {await f.close();}
});

test('빈 관제는 설명과 대화 영역을 비우고 실제 응답이 시작되면 대화를 표시한다', async () => {
    const f=await fixture('ko');
    try {
        f.document.querySelector('.dk-fold').click();
        const control=f.document.querySelector('.control');
        assert.equal(control.dataset.empty,'true');
        assert.equal(f.document.querySelector('.dk-chat .convo-inner').childElementCount,0);
        assert.equal(f.document.querySelector('.dk-context').childElementCount,0);
        assert.equal(control.textContent.includes('입력하세요.'),false);
        f.control({busy:true,since:1,rev:1});
        assert.equal(control.dataset.empty,'false');
        assert.ok(f.document.querySelector('.dk-chat .control-response.working'));
        f.control({busy:false,rev:2,items:[{k:'user',text:'질문',at:Date.now()-1},{k:'text',text:'실제 응답 내용',at:Date.now()}]});
        assert.equal(control.dataset.empty,'false');
        assert.ok(f.document.querySelector('.dk-chat .control-response').textContent.includes('실제 응답 내용'));
        f.document.querySelector('.dk-fold').click();
        f.control({busy:false,rev:3,items:[]});
        assert.equal(f.document.querySelector('.dk-preview').childElementCount,0);
    } finally {await f.close();}
});


test('관제 주제 정리는 선택한 프로젝트와 에이전트로 제안만 요청하고 작성 중 초안을 보존한다', async () => {
    const f=await fixture();
    try {
        f.document.querySelector('.gc-head').click();
        const input=f.document.querySelector('.dk-composer textarea');
        input.value='Keep this draft';input.dispatchEvent(new f.window.Event('input'));
        assert.equal(f.document.querySelector('.control .dk-organize'),null);
        openSettings(f);f.document.querySelector('.scope-topic-menu').click();
        assert.equal(f.calls.some(c=>c.name==='pod.control.send'),false);
        [...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent==='Suggest classification').click();
        await wait(()=>f.calls.some(c=>c.name==='pod.control.send'));
        const sent=f.calls.find(c=>c.name==='pod.control.send');
        assert.equal(sent.input.scope.kind,'topics');
        assert.equal(sent.input.scope.repoId,w.repoId);
        assert.equal(input.value,'Keep this draft');
        assert.equal(f.calls.some(c=>c.name==='pod.applyTopicPlan'||c.name==='pod.suggestTopics'),false);
        assert.equal(f.calls.some(c=>c.name==='pod.launchAgent'),false);
        closeSettings(f);const turn={id:'topics-1',provider:'claude',targets:[],label:'Example',displayText:'Organize topics',kind:'topics',status:'running'};
        f.document.querySelector('.dk-fold').click();
        f.control({busy:true,requestId:turn.id,rev:2,turns:[turn],live:'{"topics":[{"id":"private-json"'});
        assert.equal(f.document.querySelector('.dk-preview').textContent.includes('private-json'),false);
        assert.ok(f.document.querySelector('.dk-preview').textContent.includes('Organizing topics'));
        f.control({busy:false,requestId:turn.id,rev:3,turns:[{...turn,status:'complete'}],items:[{k:'text',text:'{"topics":[]}',at:3,requestId:turn.id}]});
        assert.equal(f.document.querySelector('.dk-preview').textContent,'The topic plan is ready.');
        f.control({provider:'gemini',rev:4});
        openSettings(f);f.document.querySelector('.scope-topic-menu').click();
        const disabled=[...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent==='Suggest classification');
        assert.equal(disabled.disabled,true);
        assert.equal(f.document.activeElement.textContent,'Edit topics');
        const count=f.calls.filter(c=>c.name==='pod.control.send').length;disabled.click();
        assert.equal(f.calls.filter(c=>c.name==='pod.control.send').length,count);
    } finally {await f.close();}
});

test('지금 브리핑은 질문 입력 없이 현재 범위로 요청하고 초안과 선택을 바꾸지 않는다', async () => {
    const f=await fixture('ko');
    try {
        f.document.querySelector('.gc-head').click();
        const input=f.document.querySelector('.dk-composer textarea');input.value='작성 중인 내용';input.dispatchEvent(new f.window.Event('input'));
        const target=f.document.querySelector('.dk-target').dataset.targetKey;
        controlAction(f,'지금 브리핑');
        await wait(()=>f.calls.some(call=>call.name==='pod.control.watch.check'));
        const call=f.calls.find(call=>call.name==='pod.control.watch.check');
        assert.equal(call.input.manual,true);
        assert.equal(call.input.scope.repoId,w.repoId);
        assert.equal(input.value,'작성 중인 내용');
        assert.equal(f.document.querySelector('.dk-target').dataset.targetKey,target);
        assert.equal(f.calls.some(call=>call.name==='pod.control.send'||call.name==='pod.launchAgent'),false);
    } finally {await f.close();}
});

test('자동 브리핑은 기본 화면을 차지하지 않고 단일 기록에서 중복 없이 복원된다', async () => {
    const note={id:'auto-note',scopeKey:'[null,null]',label:'전체 작업',answer:'지금 확인할 결과와 그 이유',at:10,fingerprint:'v1',workspaceIds:[w.id]};
    const watch={settings:{intervalMinutes:0,changes:false,scopeMode:'all'},notes:[note],error:null,saving:false};
    const f=await fixture('ko',{'mock-watch':watch});
    try {
        f.document.querySelector('.dk-fold').click();
        assert.equal(f.document.querySelectorAll('.dk-chat .msg-user').length,0);
        assert.equal(f.document.querySelector('.dk-chat').textContent.includes(note.answer),false);
        f.document.querySelector('.dk-records').click();assert.equal(f.document.querySelectorAll('.record-row').length,1);
        f.document.querySelector('.record-row').click();assert.ok(f.document.querySelector('.control-record-content').textContent.includes(note.answer));
        f.control({watch,items:[{k:'user',text:'내부 자동 브리핑 입력',at:9,requestId:note.id,controlKind:'watch'}],turns:[],rev:4});
        assert.equal(f.document.querySelectorAll('.dk-chat .msg-user').length,0);
        assert.equal([...f.document.querySelectorAll('.control-record-content .md')].filter(el=>el.textContent.includes(note.answer)).length,1);
    } finally {await f.close();}
});

test('브리핑 주기와 변화 알림·자동 범위를 사용자가 설정할 수 있다', async () => {
    const f=await fixture('ko');
    try {
        openSettings(f);f.document.querySelector('.settings-watch-details').open=true;
        const [periodic,changes]=f.document.querySelectorAll('.settings-watch input[type=checkbox]');
        periodic.checked=true;periodic.dispatchEvent(new f.window.Event('change'));
        const minutes=f.document.querySelector('.settings-watch input[type=number]');minutes.value='5';changes.checked=true;
        f.document.querySelector('.settings-watch select').value='all';
        f.document.querySelector('.watch-save').click();
        await wait(()=>f.calls.some(call=>call.name==='pod.control.watch.configure'));
        const call=f.calls.find(call=>call.name==='pod.control.watch.configure');
        assert.deepEqual(structuredClone(call.input),{intervalMinutes:5,changes:true,scopeMode:'all'});
        await wait(()=>f.calls.some(call=>call.name==='pod.control.watch.check'));
        assert.deepEqual(structuredClone(f.calls.find(call=>call.name==='pod.control.watch.check').input.scope),{repoId:null,topicKey:null});
    } finally {await f.close();}
});

test('관제 새 대화는 플러스 대신 메뉴에서 명시적으로 선택하며 응답 중에는 실행하지 않는다', async () => {
    const f=await fixture('ko');
    try {
        f.control({rev:2,items:[{k:'text',text:'이전 대화',at:1}]});
        assert.equal(f.document.querySelector('.dk-new'),null);
        f.document.querySelector('.dk-more').click();
        assert.equal(f.calls.some(c=>c.name==='pod.control.reset'),false);
        [...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent==='새 대화').click();
        assert.equal(f.calls.filter(c=>c.name==='pod.control.reset').length,1);
        f.control({busy:true,rev:3,items:[{k:'text',text:'진행 중',at:2}]});
        f.document.querySelector('.dk-more').click();
        const action=[...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent==='새 대화');
        assert.equal(action.disabled,true);action.click();
        assert.equal(f.calls.filter(c=>c.name==='pod.control.reset').length,1);
    } finally {await f.close();}
});

test('관제 위치 선택은 접기·보기 변경·새 응답·재열기에도 유지하고 초안과 대상을 보존한다', async () => {
    const f=await fixture('ko');
    try {
        const shell=f.document.querySelector('.workspace-shell');
        const style=f.document.createElement('style');style.textContent=readFileSync('src/panel/style.css','utf8');f.document.head.append(style);
        const areas=()=>f.window.getComputedStyle(shell).getPropertyValue('grid-template-areas');
        assert.equal(shell.dataset.controlDock,'bottom');
        f.document.querySelector('.gc-head').click();
        const input=f.document.querySelector('.dk-composer textarea');
        input.value='작성 중인 질문';input.dispatchEvent(new f.window.Event('input'));
        const target=f.document.querySelector('.dk-target').dataset.targetKey;
        const choose=label=>changeSetting(f,'controlPosition',({'오른쪽':'right','왼쪽':'left','아래쪽':'bottom','자동':'auto'})[label]);
        choose('오른쪽');
        assert.equal(shell.dataset.controlDock,'right');
        assert.ok(areas().includes('body control'));
        f.document.querySelector('.dk-fold').click();
        assert.equal(shell.dataset.controlDock,'right');
        f.document.querySelector('.dk-fold').click();
        f.control({rev:6,items:[{k:'text',text:'응답 내용',at:10}]});
        assert.equal(shell.dataset.controlDock,'right');
        assert.equal(f.document.querySelector('.dk-position'),null);openSettings(f);assert.equal(f.document.querySelector('[data-setting=controlPosition]').value,'right');closeSettings(f);
        for (const button of f.document.querySelectorAll('.dk-actions > button')) {
            assert.ok(button.getAttribute('aria-label'));
            assert.ok(button.querySelector('svg')?.childElementCount>0,'관제 도구 버튼의 아이콘이 비어 있으면 안 됨');
        }
        assert.equal(f.document.querySelector('.dk-composer textarea'),input);
        assert.equal(input.value,'작성 중인 질문');
        assert.equal(f.document.querySelector('.dk-target').dataset.targetKey,target);
        selectView(f,'보드');
        assert.equal(shell.dataset.controlDock,'right');
        choose('왼쪽');assert.equal(shell.dataset.controlDock,'left');assert.ok(areas().includes('control body'));
        choose('아래쪽');assert.equal(shell.dataset.controlDock,'bottom');assert.equal(areas().replaceAll('"','').replaceAll("'",'').trim(),'body control');
        controlAction(f,'크게 보기');
        assert.ok(f.document.querySelector('.control.reading'));
        assert.equal(areas().replaceAll('"','').replaceAll("'",'').trim(),'control');
        controlAction(f,'크게 보기 끝내기');
        assert.equal(f.document.querySelector('.control.reading'),null);
        choose('오른쪽');
        await wait(()=>f.stored['pod.prefs'].controlPosition==='right');
        assert.equal(f.stored['pod.prefs'].controlPosition,'right');
        const reopened=await fixture('ko',f.stored);
        try {
            assert.equal(reopened.document.querySelector('.workspace-shell').dataset.controlDock,'right');
            openSettings(reopened);assert.equal(reopened.document.querySelector('[data-setting=controlPosition]').value,'right');closeSettings(reopened);
        } finally {await reopened.close();}
        choose('자동');
        assert.equal(shell.dataset.controlPosition,'auto');
        assert.equal(f.calls.some(c=>/control.send|launchAgent|control.reset/.test(c.name)),false);
    } finally {await f.close();}
});

test('설정의 주제 탐색은 레포를 가로질러 하위 주제로 좁히며 모든 보기와 재열기에 유지된다', async () => {
    const snap=snapshot();
    snap.repos[0].topics=[{id:'dev-a',name:'Development',keywords:[]},{id:'api-a',name:'API',parent:'dev-a',keywords:[]},{id:'ops',name:'Operations',keywords:[]},{id:'ops-api',name:'API',parent:'ops',keywords:[]}];
    snap.workspaces[w.id].topic='api-a';
    const second={...structuredClone(w),id:'other-repo-work',name:'Other repo task',repoId:'other-repo',repo:'Other',topic:'api-b'};
    const third={...structuredClone(w),id:'ops-work',name:'Operations task',topic:'ops-api'};
    snap.workspaces[second.id]=second;snap.workspaces[third.id]=third;
    snap.repos[0].workspaceIds.push(third.id);
    snap.repos.push({id:'other-repo',name:'Other',topics:[{id:'dev-b',name:'Development',keywords:[]},{id:'api-b',name:'API',parent:'dev-b',keywords:[]}],workspaceIds:[second.id]});
    const f=await fixture('en',{},snap);
    const choose=(names)=>{
        openSettings(f);const key=JSON.stringify(names);
        const chip=[...f.document.querySelectorAll('.rchip')].find(el=>el.dataset.topicScope===key);
        assert.ok(chip,key);chip.click();closeSettings(f);
    };
    try {
        scopeMode(f,'topic');
        assert.equal(f.document.querySelectorAll('.gc').length,3);
        choose(['development']);
        assert.equal(f.document.querySelectorAll('.gc').length,2);
        openSettings(f);assert.equal(f.document.querySelector('.topic-children').hidden,false);closeSettings(f);
        assert.deepEqual([...f.document.querySelectorAll('.g-label.repo')].map(el=>el.textContent).sort(),['Example','Other']);
        choose(['development','api']);
        assert.equal(f.document.querySelectorAll('.gc').length,2);
        choose(['operations']);choose(['operations','api']);
        assert.equal(f.document.querySelector('.gc-title').textContent,third.name);
        assert.equal(f.document.querySelectorAll('.gc').length,1);
        const view=label=>selectView(f,label);
        view('Board');
        assert.equal(f.document.querySelectorAll('.ws').length,1);
        view('Agent');
        assert.equal(f.document.querySelectorAll('.agent-card').length,1);
        view('Graph');
        scopeMode(f,'repo');
        assert.equal(f.document.querySelectorAll('.gc').length,2);
        scopeMode(f,'topic');
        assert.equal(f.document.querySelectorAll('.gc').length,1);
        await wait(()=>f.stored['pod.prefs'].topicScope==='["operations","api"]'&&f.stored['pod.prefs'].scopeMode==='topic');
        assert.equal(f.stored['pod.prefs'].topicScope,'["operations","api"]');
        assert.equal(f.stored['pod.prefs'].repo,w.repoId);
        const reopened=await fixture('en',f.stored,snap);
        try {
            openSettings(reopened);assert.equal(reopened.document.querySelector('[data-scope-mode=topic]').getAttribute('aria-selected'),'true');closeSettings(reopened);
            assert.equal(reopened.document.querySelectorAll('.gc').length,1);
            assert.equal(reopened.document.querySelector('.gc-title').textContent,third.name);
        } finally {await reopened.close();}
        assert.equal(f.calls.some(c=>/control.send|assignTopic|setStatus|launchAgent/.test(c.name)),false);
    } finally {await f.close();}
});

test('하위 주제의 부모만 바뀌어도 기존 좌표를 재사용하지 않고 새 묶음을 그린다', async () => {
    const f=await fixture();
    try {
        const next=snapshot();
        next.repos[0].topics=[{id:'one',name:'One',keywords:[]},{id:'two',name:'Two',keywords:[]},{id:'child',name:'Child',parent:'one',keywords:[]}];
        next.workspaces[w.id].topic='child';
        const other={...structuredClone(w),id:'second-work',name:'Second',topic:'two'};
        next.workspaces[other.id]=other;next.repos[0].workspaceIds.push(other.id);
        f.emit(next);
        await wait(()=>f.document.querySelectorAll('.gh-name').length===3);
        const changed=structuredClone(next);changed.repos[0].topics[2].parent='two';
        f.emit(changed);
        await wait(()=>f.document.querySelectorAll('.gh-name').length===2);
        assert.deepEqual([...f.document.querySelectorAll('.gh-name')].map(el=>el.textContent).sort(),['Child','Two']);
    } finally {await f.close();}
});

test('자동 정리는 수동 위치가 없어도 항상 표시하고 현재 보기의 위치만 초기화한다', async () => {
    const active=JSON.stringify(['topic',w.repoId,w.id]);
    const other=JSON.stringify(['status',w.repoId,w.id]);
    const positions={[active]:{x:900,y:800},[other]:{x:-300,y:-200}};
    const f=await fixture('ko',{'pod.prefs':{view:'graph',repo:w.repoId,lang:'ko',groupBy:'topic',graphPositions:positions}});
    try {
        const button=f.document.querySelector('.g-autolayout');
        assert.ok(button);
        assert.equal(button.hidden,false);
        button.click();
        await wait(()=>!!f.stored['pod.prefs'] && !f.stored['pod.prefs'].graphPositions[active]);
        assert.deepEqual(f.stored['pod.prefs'].graphPositions,{[other]:positions[other]});
        assert.equal(f.document.querySelector('.g-autolayout').hidden,false);
        const first=f.stored['pod.prefs'].graphPositions;
        f.document.querySelector('.g-autolayout').click();
        assert.deepEqual(f.stored['pod.prefs'].graphPositions,first);
        assert.equal(f.calls.some(c=>/assignTopic|setStatus|control.send|launchAgent/.test(c.name)),false);
    } finally {await f.close();}
});

test('날짜 탐색은 지도 위에 독립된 행으로 두고 관제와 함께 접히거나 이동하지 않는다',async()=>{
    const f=await fixture('ko');
    try{
        const strip=f.document.querySelector('.progress-strip'),stage=f.document.querySelector('.graph-stage');
        assert.equal(stage.firstElementChild,strip);
        assert.equal(strip.nextElementSibling,f.document.querySelector('.graph-wrap'));
        f.document.querySelector('.gc-head').click();
        f.document.querySelector('.dk-fold').click();
        assert.equal(stage.firstElementChild,strip);
        assert.equal(f.document.querySelector('.control').contains(strip),false);
    }finally{await f.close();}
});

test('기록 지도는 현재의 겹친 수동 위치를 따르지 않고 자동 정리해도 현재 배치를 보존한다',async()=>{
    const source=snapshot();source.at=Date.now();
    const other={...structuredClone(source.workspaces[w.id]),id:'another-work',name:'Another task'};
    other.agents[0].key='another-session';
    source.workspaces[other.id]=other;source.repos[0].workspaceIds.push(other.id);
    const positions=Object.fromEntries([w.id,other.id].map(id=>[JSON.stringify(['topic',w.repoId,id]),{x:120,y:160}]));
    const f=await fixture('ko',{'pod.prefs':{view:'graph',repo:w.repoId,lang:'ko',groupBy:'topic',graphPositions:positions}},source);
    const coordinates=()=>[...f.document.querySelectorAll('.g-ws')].map(el=>el.getAttribute('transform'));
    const separated=()=>{
        const boxes=[...f.document.querySelectorAll('.g-ws')].map(el=>{
            const [x,y]=el.getAttribute('transform').match(/-?\d+(?:\.\d+)?/g).map(Number),fo=el.querySelector('foreignObject');
            return {x:x+Number(fo.getAttribute('x')),y:y+Number(fo.getAttribute('y')),w:Number(fo.getAttribute('width')),h:Number(fo.getAttribute('height'))};
        });
        const [a,b]=boxes;
        return boxes.length===2&&(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
    };
    try{
        await wait(()=>f.calls.some(c=>c.name==='pod.progress.view'));
        await wait(()=>coordinates().every(value=>value==='translate(120.0 160.0)'));
        const next=structuredClone(source);next.at++;
        Object.values(next.workspaces).forEach(work=>work.agents[0].lastMessage='Observed change');f.emit(next);
        await wait(()=>f.document.querySelectorAll('.gc-progress').length===2);
        f.document.querySelector('.progress-today').click();
        await wait(()=>f.document.querySelectorAll('.progress-day-work').length===2);
        const button=f.document.querySelector('.g-autolayout');
        assert.equal(button.disabled,false);
        await wait(separated);
        button.click();
        await wait(separated);
        assert.deepEqual(f.stored['pod.prefs'].graphPositions,positions);
        f.document.querySelector('.progress-now').click();
        await wait(()=>coordinates().every(value=>value==='translate(120.0 160.0)'));
        assert.deepEqual(f.stored['pod.prefs'].graphPositions,positions);
        assert.equal(f.calls.some(c=>/assignTopic|setStatus|control.send|launchAgent/.test(c.name)),false);
    }finally{await f.close();}
});

test('분류안은 주제 트리·이동 근거를 검토한 뒤에만 적용하고 실패 시 검토창을 유지한다', async () => {
    const f=await fixture();
    const plan={repoId:w.repoId,baseFingerprint:'test',topics:[{id:'product',name:'Product',keywords:[]},{id:'review',name:'Review',parent:'product',keywords:[]}],assignments:[{workspaceId:w.id,topicId:'review',reason:'Explicit review question'}]};
    try {
        f.control({rev:4,topicPlan:plan});
        assert.equal(f.calls.some(c=>c.name==='pod.applyTopicPlan'),false);
        assert.equal(f.document.querySelector('.dk-topic-proposal'),null);
        controlAction(f,'Review topic plan for Example');
        assert.ok(f.document.querySelector('.topic-review-tree').textContent.includes('Product'));
        assert.ok(f.document.querySelector('.topic-review-changes').textContent.includes('Explicit review question'));
        f.failTopicApply(true);f.document.querySelector('form button[type=submit]').click();
        await wait(()=>!!f.document.querySelector('.toast.err'));
        assert.ok(f.document.querySelector('form.sheet'));
        f.failTopicApply(false);f.document.querySelector('form button[type=submit]').click();
        await wait(()=>!f.document.querySelector('form.sheet'));
        assert.equal(f.calls.filter(c=>c.name==='pod.applyTopicPlan').length,2);
    } finally {await f.close();}
});

test('날짜 기록은 같은 지도에 과거 이름을 보이고 지시를 잠근 뒤 정확한 현재 대상으로 이어간다',async()=>{
    const source=snapshot();source.at=Date.now();source.workspaces[w.id].agents[0].tool=null;
    const f=await fixture('ko',{},source);
    try {
        await wait(()=>f.calls.some(c=>c.name==='pod.progress.view'));
        f.document.querySelector('.gc-sess').click();
        const area=f.document.querySelector('.dk-composer textarea');area.value='Keep this draft';area.dispatchEvent(new f.window.Event('input'));
        const changed=structuredClone(source);changed.at+=1;changed.workspaces[w.id].agents[0].lastMessage='A newly observed result';f.emit(changed);
        await wait(()=>f.document.querySelector('.gc-progress')?.textContent.includes('1'));
        changed.at+=1;changed.workspaces[w.id].name='Renamed current work';f.emit(structuredClone(changed));
        f.document.querySelector('.progress-today').click();
        await wait(()=>!!f.document.querySelector('.progress-day-work'));f.document.querySelector('.progress-day-work').click();await wait(()=>!!f.document.querySelector('.progress-entry'));
        assert.equal(f.document.querySelector('.control').dataset.history,'true');
        assert.equal(f.document.querySelector('.gc-title').textContent,'Example task');
        assert.equal(area.value,'Keep this draft');assert.equal(area.readOnly,true);
        assert.equal(controlAction(f,'지금 브리핑',false).disabled,true);closeSettings(f);
        assert.equal(f.document.querySelector('.gc-add').disabled,true);
        assert.equal(f.document.querySelector('.progress-evidence').open,false);
        f.document.querySelector('.dk-composer .send').click();
        assert.equal(f.calls.some(c=>c.name==='pod.control.send'),false);
        f.document.querySelector('.progress-resume').click();
        await wait(()=>f.document.querySelector('.control').dataset.history==='false');
        assert.equal(f.document.querySelector('.gc-title').textContent,'Renamed current work');
        assert.ok(f.document.querySelector('.dk-target').textContent.includes(w.agents[0].title));
        assert.equal(area.value,'Keep this draft');assert.equal(area.readOnly,false);
        assert.equal(f.calls.some(c=>/send|setStatus|focusAgent|openWorkspace|conversation/.test(c.name)),false);
    }finally{await f.close();}
});

test('근거의 분류는 작업 상태를 바꾸지 않고 경험치 UI를 표시하지 않는다',async()=>{
    const source=snapshot();source.at=Date.now();
    const f=await fixture('ko',{},source);
    try{
        await wait(()=>f.calls.some(c=>c.name==='pod.progress.view'));
        const next=structuredClone(source);next.at+=1;next.workspaces[w.id].agents[0].lastMessage='<script>window.evil=true</script> Found a reproduction condition';f.emit(next);
        await wait(()=>!!f.document.querySelector('.gc-progress'));
        f.document.querySelector('.progress-today').click();await wait(()=>!!f.document.querySelector('.progress-day-work'));f.document.querySelector('.progress-day-work').click();await wait(()=>!!f.document.querySelector('.progress-evidence'));
        const details=f.document.querySelector('.progress-evidence');details.open=true;
        assert.equal(details.querySelector('script'),null);assert.equal(f.window.evil,undefined);
        [...details.querySelectorAll('button')].find(b=>b.textContent==='기록 분류').click();
        [...f.document.querySelectorAll('.menu .mi')].find(b=>b.textContent==='조사').click();
        await wait(()=>f.document.querySelector('.progress-evidence')?.textContent.includes('사용자 확인'));
        assert.equal(f.document.querySelector('.progress-entry-xp,.progress-profile'),null);
        assert.equal(f.document.querySelector('.progress-evidence').open,true);
        assert.equal(f.calls.some(c=>/send|setStatus|openWorkspace/.test(c.name)),false);
        [...f.document.querySelectorAll('.progress-evidence button')].find(b=>b.textContent==='진전 기록 취소').click();
        await wait(()=>f.document.querySelector('.progress-evidence')?.textContent.includes('진전 기록 취소됨'));
        assert.equal(f.document.querySelector('.progress-evidence').textContent.includes('진전 기록 취소됨'),true);
    }finally{await f.close();}
});

test('질문 없는 대기는 조용하게 표시하고 날짜 전환은 모델 호출·완료 처리를 만들지 않는다',async()=>{
    const source=snapshot();source.at=Date.now();source.workspaces[w.id].agents[0].tool=null;
    const f=await fixture('ko',{},source);
    try{
        await wait(()=>f.calls.some(c=>c.name==='pod.progress.view'));
        assert.equal(f.document.querySelector('.gc').dataset.attention,'false');
        const input=f.document.querySelector('.progress-date');input.value='2020-01-01';input.dispatchEvent(new f.window.Event('change'));
        await wait(()=>f.document.querySelector('.progress-context')?.textContent.includes('기록 수집 전'));
        assert.equal(f.document.querySelectorAll('.gc').length,0);
        assert.equal(f.calls.some(c=>/send|setStatus|control.watch.check/.test(c.name)),false);
        f.document.querySelector('.progress-now').click();
        await wait(()=>!!f.document.querySelector('.gc'));
        assert.equal(f.document.querySelectorAll('.gc-glyph[data-type="claude"] svg').length,1);
        assert.equal(f.document.querySelector('.session-figure'),null);
    }finally{await f.close();}
});

test('사라진 작업은 현재의 다른 작업으로 재연결하지 않고 과거 기록을 유지한다',async()=>{
    const source=snapshot();source.at=Date.now();const f=await fixture('ko',{},source);
    try{
        await wait(()=>f.calls.some(c=>c.name==='pod.progress.view'));
        const changed=structuredClone(source);changed.at+=1;changed.workspaces[w.id].agents[0].lastMessage='Historical result';f.emit(changed);
        await wait(()=>!!f.document.querySelector('.gc-progress'));
        f.emit({at:changed.at+1,repos:[],workspaces:{},statuses:[]});
        f.document.querySelector('.progress-today').click();await wait(()=>!!f.document.querySelector('.progress-day-work'));
        f.document.querySelector('.progress-day-work').click();await wait(()=>!!f.document.querySelector('.progress-resume'));
        f.document.querySelector('.progress-resume').click();
        assert.equal(f.document.querySelector('.control').dataset.history,'true');
        assert.equal(f.document.querySelector('.progress-evidence p').textContent,'Historical result');
        assert.equal(f.calls.some(c=>/send|setStatus|openWorkspace|focusAgent/.test(c.name)),false);
    }finally{await f.close();}
});

test('중요도 배지에서 P0를 지정하고 자동으로 복귀해도 세션 지시·작업 상태는 바뀌지 않는다',async()=>{
    const f=await fixture('ko');
    try{
        assert.equal(f.document.querySelector('.gc .work-priority').textContent,'P1');
        f.document.querySelector('.gc .work-priority').click();
        [...f.document.querySelectorAll('.menu .mi')].find(b=>b.textContent.startsWith('P0')).click();
        await wait(()=>f.document.querySelector('.gc .work-priority')?.textContent==='P0');
        assert.equal(f.stored['pod.work-priorities.v1'][w.id].level,'P0');
        f.document.querySelector('.gc-sess').click();
        assert.equal(f.document.querySelector('.dk-context .work-priority').textContent,'P0');
        assert.equal(f.document.querySelector('.dk-priority-reason').textContent,'사용자 지정');
        f.document.querySelector('.gc .work-priority').click();
        [...f.document.querySelectorAll('.menu .mi')].find(b=>b.textContent==='자동 분류').click();
        await wait(()=>f.document.querySelector('.gc .work-priority')?.textContent==='P1');
        assert.equal(f.document.querySelector('.progress-profile,.progress-xp-track,.progress-entry-xp'),null);
        assert.equal(f.calls.some(c=>/control.send|setStatus|focusAgent|openWorkspace/.test(c.name)),false);
    }finally{await f.close();}
});

test('중요도 필터는 P0 지정 작업만 보여주고 저장 실패는 이전 배지를 유지한다',async()=>{
    const source=snapshot(),second=structuredClone(w);second.id='second';second.name='Other task';second.agents=[];source.workspaces.second=second;source.repos[0].workspaceIds.push('second');
    const f=await fixture('ko',{},source);
    try{
        const first=f.document.querySelector(`[data-work="${w.id}"] .work-priority`);first.click();
        [...f.document.querySelectorAll('.menu .mi')].find(b=>b.textContent.startsWith('P0')).click();
        await wait(()=>f.document.querySelector(`[data-work="${w.id}"] .work-priority`)?.textContent==='P0');
        openSettings(f);f.document.querySelector('.priority-filter').click();[...f.document.querySelectorAll('.menu .mi')].find(b=>b.textContent==='P0').click();closeSettings(f);
        assert.equal(f.document.querySelectorAll('.gc').length,1);
        assert.equal(f.document.querySelector('.gc').dataset.work,w.id);
        f.fail(true);f.document.querySelector('.gc .work-priority').click();[...f.document.querySelectorAll('.menu .mi')].find(b=>b.textContent.startsWith('P2')).click();
        await wait(()=>f.calls.filter(c=>c.name==='pod.priority.set').length===2);
        assert.equal(f.document.querySelector('.gc .work-priority').textContent,'P0');
        assert.equal(f.stored['pod.work-priorities.v1'][w.id].level,'P0');
    }finally{await f.close();}
});


test('대시보드는 기존 보기와 관제를 공유하고 선택만으로 새 모델·세션을 실행하지 않는다',async()=>{
 const f=await fixture('ko');try{
  selectView(f,'대시보드');
  await wait(()=>!!f.document.querySelector('.dashboard'));
  assert.equal(f.document.querySelector('.db-tabs').children.length,6);
  f.document.querySelector('.db-work').click();
  assert.ok(f.document.querySelector('.dk-target').textContent.includes(w.name));
  assert.equal(f.calls.some(c=>/control.send|launchAgent|focusAgent|openWorkspace/.test(c.name)),false);
  await wait(()=>f.stored['pod.prefs'].view==='dashboard');
  assert.equal(f.stored['pod.prefs'].view,'dashboard');
 }finally{await f.close()}
});

test('월별 PR은 달력 없이 전체 합계·100건 페이지·검색·작성자 범위를 유지한다',async()=>{
 const records=Array.from({length:150},(_,i)=>({id:'merge:'+i,kind:'merge',at:Date.now()-i,title:'Merged '+i,repoId:w.repoId,repo:w.repo,workspaceId:null,sessionKey:null,evidence:'main',confirmation:'observation',pr:{number:i+1,url:'https://github.com/example/project/pull/'+(i+1),base:'main',author:'tester',createdAt:Date.now()-3600000}}));
 const f=await fixture('ko',{'mock-dashboard-records':records});try{
  selectView(f,'대시보드');
  f.document.querySelector('[data-dashboard-tab=activity]').click();
  await wait(()=>f.document.querySelectorAll('.db-record').length===100);
  assert.equal(f.document.querySelector('.db-metric strong').textContent,'150');assert.equal(f.document.querySelector('.calendar'),null);
  f.document.querySelector('.db-more').click();await wait(()=>f.document.querySelectorAll('.db-record').length===150);
  const author=f.document.querySelector('.db-author');author.value='all';author.dispatchEvent(new f.window.Event('change'));await wait(()=>f.calls.some(c=>c.name==='pod.dashboard.month'&&c.input.author==='all'));
  const search=f.document.querySelector('.search input');search.value='Merged 149';search.dispatchEvent(new f.window.Event('input'));await wait(()=>f.document.querySelectorAll('.db-record').length===1);assert.equal(f.document.querySelector('.db-metric strong').textContent,'1');
  const month=f.document.querySelector('.db-month');month.value='2026-10';month.dispatchEvent(new f.window.Event('change'));await wait(()=>f.calls.some(c=>c.name==='pod.dashboard.month'&&c.input.month==='2026-10'));
 }finally{await f.close()}
});

test('월별 근거를 보는 동안 지시는 잠기고 현재 작업으로 돌아오면 이전 초안을 복원한다',async()=>{
 const records=[{id:'record-one',kind:'merge',at:Date.now(),title:'Historical result',repoId:w.repoId,repo:w.repo,workspaceId:w.id,sessionKey:w.agents[0].key,evidence:'main',confirmation:'observation',pr:{number:12,url:'https://github.com/example/project/pull/12',base:'main',author:'tester',createdAt:Date.now()-3600000}}];
 const f=await fixture('ko',{'mock-dashboard-records':records});try{
  f.document.querySelector('.gc-sess').click();const input=f.document.querySelector('.dk-composer textarea');input.value='Keep exact draft';input.dispatchEvent(new f.window.Event('input'));
  selectView(f,'대시보드');f.document.querySelector('[data-dashboard-tab=activity]').click();await wait(()=>!!f.document.querySelector('.db-record'));
  f.document.querySelector('.db-record').click();assert.equal(f.document.querySelector('.control').dataset.history,'true');assert.equal(input.readOnly,true);assert.equal(input.value,'Keep exact draft');
  const css=f.document.createElement('style');css.textContent=readFileSync('src/panel/style.css','utf8');f.document.head.append(css);assert.ok(f.window.getComputedStyle(f.document.querySelector('.workspace-shell')).getPropertyValue('grid-template-rows').trim().endsWith(' auto'),'과거 기록의 관제 요약은 고정 높이를 차지하지 않는다');
  f.document.querySelector('.dashboard .db-continue').click();await wait(()=>f.document.querySelector('.control').dataset.history==='false');assert.equal(input.readOnly,false);assert.equal(input.value,'Keep exact draft');assert.ok(f.document.querySelector('.dk-target').textContent.includes(w.agents[0].title));
  assert.equal(f.calls.some(c=>/control.send|launchAgent|focusAgent|openWorkspace/.test(c.name)),false);
 }finally{await f.close()}
});

test('컴퓨터 조회는 컴퓨터 탭에서만 요청하고 설정된 위젯을 감출 수 있다',async()=>{
 const f=await fixture('ko');try{
  selectView(f,'대시보드');assert.equal(f.calls.some(c=>c.name==='pod.dashboard.machine'),false);
  const monthlyBefore=f.calls.filter(c=>c.name==='pod.dashboard.month').length;f.document.querySelector('[data-dashboard-tab=flow]').click();assert.equal(f.document.querySelector('.db-month'),null);assert.equal(f.calls.filter(c=>c.name==='pod.dashboard.month').length,monthlyBefore);
  f.document.querySelector('[data-dashboard-tab=machine]').click();await wait(()=>!!f.document.querySelector('.db-cpu-chart'));assert.ok(f.document.querySelector('.db-machine-source').textContent.includes('fictional-host'));
  assert.equal(f.document.querySelector('.db-widgets'),null);openSettings(f);f.document.querySelector('.db-widgets').click();[...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent.includes('컴퓨터 상태')).click();closeSettings(f);assert.equal(f.document.querySelector('[data-widget=cpu]').hidden,true);
  selectView(f,'그래프');const before=f.calls.filter(c=>c.name==='pod.dashboard.machine').length;f.emit(snapshot());assert.equal(f.calls.filter(c=>c.name==='pod.dashboard.machine').length,before);
 }finally{await f.close()}
});


test('개발 결과의 병합 목록은 최근 메모가 100건 넘어도 첫 화면에 나타난다',async()=>{
 const notes=Array.from({length:110},(_,i)=>({id:'recent-note-'+i,kind:'note',at:Date.now()-i,title:'Recent note',repoId:w.repoId,repo:w.repo,workspaceId:null,sessionKey:null,evidence:'Note',confirmation:null}));
 notes.push({id:'older-merge',kind:'merge',at:Date.now()-10000,title:'Earlier merged PR',repoId:w.repoId,repo:w.repo,workspaceId:null,sessionKey:null,evidence:'main',confirmation:'observation',pr:{number:9,url:'https://github.com/example/project/pull/9',base:'main',author:'tester',createdAt:Date.now()-3600000}});
 const f=await fixture('ko',{'mock-dashboard-records':notes});try{
  selectView(f,'대시보드');f.document.querySelector('[data-dashboard-tab=git]').click();
  await wait(()=>!!f.document.querySelector('[data-record-id="older-merge"]'));assert.equal(f.document.querySelectorAll('.db-record').length,1);assert.equal(f.calls.filter(c=>c.name==='pod.dashboard.month').at(-1).input.kind,'merge');
 }finally{await f.close()}
});


test('월별 기록을 읽는 동안 메타데이터 갱신은 필터·행·선택 근거를 다시 만들지 않는다',async()=>{
 const records=[{id:'stable-pr',kind:'merge',at:Date.now(),title:'Stable result',repoId:w.repoId,repo:w.repo,workspaceId:null,sessionKey:null,evidence:'main',confirmation:'observation',pr:{number:9,url:'https://github.com/example/project/pull/9',base:'main',author:'tester',createdAt:Date.now()-100000}}];
 const f=await fixture('ko',{'mock-dashboard-records':records});try{
  selectView(f,'대시보드');f.document.querySelector('[data-dashboard-tab=activity]').click();await wait(()=>!!f.document.querySelector('[data-record-id="stable-pr"]'));
  const month=f.document.querySelector('.db-month'),row=f.document.querySelector('[data-record-id="stable-pr"]');row.click();const stableRow=f.document.querySelector('[data-record-id="stable-pr"]'),source=f.document.querySelector('.db-record-detail');const next=snapshot();next.workspaces[w.id].agents[0].updatedAt=Date.now();f.emit(next);
  assert.ok(f.document.querySelector('.db-month')===month);assert.ok(f.document.querySelector('[data-record-id="stable-pr"]')===stableRow);assert.ok(f.document.querySelector('.db-record-detail')===source);
 }finally{await f.close()}
});







test('설정으로 옮긴 선택지는 기본 화면에 없고 설정을 닫아도 초안과 대상을 유지한다',async()=>{
 const f=await fixture('ko');try{
  assert.equal(f.document.querySelector('.top [role=tab]'),null);
  assert.equal(f.document.querySelector('.top .scope-bar'),null);
  assert.equal(f.document.querySelector('.dk-agent-select'),null);
  assert.equal(f.document.querySelector('.dk-position'),null);
  f.document.querySelector('.gc-head').click();
  const area=f.document.querySelector('.dk-composer textarea');area.value='설정 중에도 남을 초안';area.dispatchEvent(new f.window.Event('input'));
  const target=f.document.querySelector('.dk-target').dataset.targetKey;
  f.document.querySelector('.settings-open').focus();openSettings(f);const page=f.document.querySelector('.settings-page');assert.equal(page.getAttribute('role'),'dialog');
  assert.ok(page.querySelector('[data-setting=appearance]'));assert.ok(page.querySelector('.filter-btn'));assert.ok(page.querySelector('.scope-bar'));assert.ok(page.querySelector('.dk-agent-select'));
  page.querySelector('.filter-btn').click();assert.ok(f.document.querySelector('.menu'));
  f.document.dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(f.document.querySelector('.menu'),null);assert.equal(f.document.querySelector('.settings-page'),page);
  assert.ok(page.querySelector('.settings-header .settings-back'));assert.equal(page.querySelector('.sheet-actions'),null);
  page.querySelector('.settings-back').click();await wait(()=>!f.document.querySelector('.settings-page'));
  assert.equal(f.document.activeElement,f.document.querySelector('.settings-open'));
  assert.equal(f.document.querySelector('.dk-composer textarea'),area);assert.equal(area.value,'설정 중에도 남을 초안');assert.equal(f.document.querySelector('.dk-target').dataset.targetKey,target);
  assert.equal(f.calls.some(c=>/control.send|control.watch.configure|launchAgent/.test(c.name)),false);
 }finally{await f.close()}
});

test('테마·기본 화면·표시 상태는 다시 열어도 유지하고 기존 배치 설정을 보존한다',async()=>{
 const f=await fixture('ko',{'pod.prefs':{lang:'ko',view:'graph',repo:w.repoId,hidden:['completed'],graphSections:{'kept':'closed'},controlPosition:'left'}});try{
  changeSetting(f,'appearance','light');assert.ok(f.document.documentElement.classList.contains('light'));
  selectView(f,'보드');
  openSettings(f);f.document.querySelector('.filter-btn').click();[...f.document.querySelectorAll('.sf-row')].find(el=>el.textContent.includes('완료')).click();closeSettings(f);
  await wait(()=>f.stored['pod.prefs']?.appearance==='light'&&f.stored['pod.prefs']?.view==='board'&&!f.stored['pod.prefs']?.hidden.includes('completed'));
  assert.equal(f.stored['pod.prefs'].graphSections.kept,'closed');assert.equal(f.stored['pod.prefs'].controlPosition,'left');
  const next=await fixture('ko',f.stored);try{assert.ok(next.document.documentElement.classList.contains('light'));assert.equal(selectedView(next),'보드');assert.equal(next.document.querySelector('.workspace-shell').dataset.controlDock,'left')}finally{await next.close()}
  changeSetting(f,'appearance','dark');assert.equal(f.document.documentElement.classList.contains('light'),false);
 }finally{await f.close()}
});

test('설정 저장 실패는 접힌 자동 브리핑 밖에 보이며 재시도로 저장할 수 있다',async()=>{
 const f=await fixture('ko');try{
  f.fail(true);openSettings(f);const theme=f.document.querySelector('[data-setting=appearance]');theme.value='light';theme.dispatchEvent(new f.window.Event('change'));
  await wait(()=>!!f.document.querySelector('.settings-preferences-error').textContent);
  const error=f.document.querySelector('.settings-preferences-error');assert.equal(error.closest('details'),null);assert.ok(error.textContent.includes('저장하지 못'));
  assert.notEqual(f.stored['pod.prefs'].appearance,'light');assert.equal(f.document.querySelector('.settings-retry').hidden,false);
  f.fail(false);f.document.querySelector('.settings-retry').click();await wait(()=>f.stored['pod.prefs'].appearance==='light');await wait(()=>!error.textContent);assert.equal(f.document.querySelector('.settings-retry').hidden,true);
 }finally{await f.close()}
});

test('언어 설정은 즉시 새로고침하거나 초안을 지우지 않고 다음 로드용으로 저장한다',async()=>{
 const f=await fixture('ko');try{
  f.document.querySelector('.gc-head').click();const area=f.document.querySelector('.dk-composer textarea');area.value='계속 작성';area.dispatchEvent(new f.window.Event('input'));
  changeSetting(f,'language','en');await wait(()=>f.stored['pod.prefs'].lang==='en');
  assert.equal(f.window.localStorage.getItem('pod.lang'),'ko');assert.equal(f.document.querySelector('.dk-composer textarea'),area);assert.equal(area.value,'계속 작성');
  changeSetting(f,'appearance','dark');await wait(()=>f.stored['pod.prefs'].appearance==='dark');assert.equal(f.stored['pod.prefs'].lang,'en');
 }finally{await f.close()}
});



test('위젯 저장 실패는 설정 안에서 보이고 다시 저장하면 오류와 미저장 상태를 해소한다',async()=>{
 const f=await fixture('ko');try{
  const css=f.document.createElement('style');css.textContent=readFileSync('src/panel/style.css','utf8');f.document.head.append(css);
  selectView(f,'대시보드');f.document.querySelector('[data-dashboard-tab=machine]').click();await wait(()=>!!f.document.querySelector('.db-cpu-chart'));
  await wait(()=>f.stored['pod.dashboard.prefs.v1']?.tab==='machine');
  f.fail(true);openSettings(f);f.document.querySelector('.db-widgets').click();[...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent.includes('컴퓨터 상태')).click();
  await wait(()=>!!f.document.querySelector('.settings-dashboard-error').textContent);
  assert.equal(f.document.querySelector('.settings-page .settings-dashboard-retry').hidden,false);
  assert.notEqual(f.stored['pod.dashboard.prefs.v1'].hidden['machine:cpu'],true);
  f.fail(false);f.document.querySelector('.settings-dashboard-retry').click();await wait(()=>f.stored['pod.dashboard.prefs.v1'].hidden['machine:cpu']===true);
  await wait(()=>!f.document.querySelector('.settings-dashboard-error').textContent);assert.equal(f.document.querySelector('.settings-dashboard-retry').hidden,true);assert.equal(f.window.getComputedStyle(f.document.querySelector('.settings-dashboard-retry')).display,'none');
 }finally{await f.close()}
});

test('설정의 관제 에이전트 변경 실패는 현재 에이전트와 초안을 보존하고 재선택할 수 있다',async()=>{
 const f=await fixture('ko');try{
  f.document.querySelector('.gc-head').click();const area=f.document.querySelector('.dk-composer textarea');area.value='보존할 질문';area.dispatchEvent(new f.window.Event('input'));
  openSettings(f);const choose=()=>{f.document.querySelector('.dk-agent-select').click();[...f.document.querySelectorAll('.menu .mi')].find(el=>el.textContent.includes('Codex')).click()};
  f.failProvider(true);choose();await wait(()=>!!f.document.querySelector('.settings-provider-error').textContent);
  assert.equal(f.document.querySelector('.dk-agent-label').textContent,'Claude');assert.equal(area.value,'보존할 질문');
  f.failProvider(false);choose();await wait(()=>f.document.querySelector('.dk-agent-label').textContent==='Codex');assert.equal(f.document.querySelector('.settings-provider-error').textContent,'');assert.equal(area.value,'보존할 질문');
  assert.equal(f.calls.some(c=>/control.send|launchAgent/.test(c.name)),false);
 }finally{await f.close()}
});

test('펼쳐 둔 관제로 다시 시작하면 바깥 배치도 펼침을 복원하고 집중 본문 위에 빈 행을 남기지 않는다',async()=>{
 for(const view of ['focus','graph']){
  const f=await fixture('ko',{'mock-dock-open':true,'pod.prefs':{lang:'ko',view,repo:w.repoId,controlPosition:'bottom'}});
  try{
   f.control({items:[{k:'text',text:'계속 읽을 응답',at:1}]});
   const shell=f.document.querySelector('.workspace-shell');
   assert.equal(f.document.querySelector('.control').classList.contains('open'),true);
   assert.equal(shell.classList.contains('control-collapsed'),false);
   const css=f.document.createElement('style');css.textContent=readFileSync('src/panel/style.css','utf8');f.document.head.append(css);
   const rows=f.window.getComputedStyle(shell).getPropertyValue('grid-template-rows').trim();
   assert.equal(rows.startsWith('0 '),view==='focus');
   assert.equal(shell.dataset.controlDock,'bottom');
  }finally{await f.close()}
 }
});







test('실제로 빈 스냅샷을 받으면 로딩을 끝내고 빈 목록을 표시한다',async()=>{
 const f=await fixture('en',{'mock-new-user':true},{at:20,repos:[],workspaces:{},statuses:[]});try{
  await wait(()=>!!f.document.querySelector('.flow-list'));
  assert.ok(f.document.querySelector('.focus-map-heading').textContent.includes('0 sessions'));
  assert.equal(f.document.querySelector('.focus-map').textContent.includes('Loading sessions'),false);
 }finally{await f.close()}
});

test('작은 변경 신호를 받으면 전체 세션을 다시 조회하고 작성 중 초안을 보존한다',async()=>{
 const f=await fixture('en',{'mock-new-user':true});try{
  await wait(()=>!!f.document.querySelector('.focus-stage'));
  const area=f.document.querySelector('.dk-composer textarea');area.value='Keep current draft';area.dispatchEvent(new f.window.Event('input'));
  const source=snapshot();source.workspaces[w.id].agents.push({...w.agents[0],key:'new-invalidated-session',title:'New session from invalidation'});
  const before=f.calls.filter(c=>c.name==='pod.snapshot').length;f.invalidate(source);
  await wait(()=>f.document.body.textContent.includes('New session from invalidation'));
  assert.equal(f.calls.filter(c=>c.name==='pod.snapshot').length,before+1);assert.equal(area.value,'Keep current draft');
 }finally{await f.close()}
});


test('리마인드 저장 실패는 항목과 초안을 남기고 설정에서 표시를 끌 수 있다',async()=>{
 const source=snapshot();Object.assign(source.workspaces[w.id].agents[0],{state:'idle',tool:null});
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>!!f.document.querySelector('.reminder-row'));const area=f.document.querySelector('.dk-composer textarea');area.value='Keep draft';area.dispatchEvent(new f.window.Event('input'));
  f.fail(true);[...f.document.querySelectorAll('.reminder-meta button')].find(b=>b.textContent==='Seen').click();await wait(()=>!!f.document.querySelector('.reminder-error'));
  assert.ok(f.document.querySelector('.reminder-row'));assert.equal(area.value,'Keep draft');f.fail(false);
  changeSetting(f,'showReminders','off');assert.equal(f.document.querySelector('.dk-reminders').hidden,true);assert.equal(area.value,'Keep draft');await wait(()=>f.stored['pod.prefs']?.showReminders===false);
  changeSetting(f,'showReminders','on');await wait(()=>!f.document.querySelector('.dk-reminders').hidden);assert.ok(f.document.querySelector('.reminder-row'));
 }finally{await f.close()}
});

test('예약 알림 설정은 표시 설정과 독립이고 저장 실패 시 기존 값과 예약을 보존한다',async()=>{
 const f=await fixture('en',{'mock-new-user':true});try{
  await f.window.orca.plugin.request('pod.reminders.change',{action:'pin',workspaceId:w.id,sessionKey:w.agents[0].key,title:'Timed task',minutes:30});
  await wait(()=>!!f.document.querySelector('[data-reminder-disclosure=upcoming]'));
  assert.ok(f.document.querySelector('.focus-reminders').textContent.includes('Notification scheduled for'));
  openSettings(f);await wait(()=>!f.document.querySelector('[data-setting=reminderNotifications]').disabled);
  const notifications=f.document.querySelector('[data-setting=reminderNotifications]');
  f.fail(true);notifications.value='off';notifications.dispatchEvent(new f.window.Event('change'));await wait(()=>f.document.querySelector('.settings-page').textContent.includes('Could not save notification settings'));
  assert.equal(f.document.querySelector('[data-setting=reminderNotifications]').value,'on');
  f.fail(false);changeSetting(f,'reminderNotifications','off');await wait(()=>f.stored[REMINDERS_KEY].notificationsEnabled===false);
  assert.ok(f.document.querySelector('.focus-reminders').textContent.includes('Notifications paused'));
  const deadline=f.stored[REMINDERS_KEY].saved[0].notification.at;
  changeSetting(f,'showReminders','off');assert.equal(f.document.querySelector('.dk-reminders').hidden,true);
  changeSetting(f,'reminderNotifications','on');await wait(()=>f.stored[REMINDERS_KEY].notificationsEnabled===true);
  assert.equal(f.stored[REMINDERS_KEY].saved[0].notification.at,deadline);
 }finally{await f.close()}
});

test('불명확 알림은 성공으로 표시하지 않고 명시 재시도 버튼을 제공한다',async()=>{
 const f=await fixture('en',{'mock-new-user':true});try{
  const v=await f.window.orca.plugin.request('pod.reminders.change',{action:'pin',workspaceId:w.id,sessionKey:w.agents[0].key,title:'Retry task'});
  v.items[0].notification={state:'uncertain',at:Date.now()-1000,attemptedAt:Date.now()-1000};f.reminders(v);
  assert.ok(f.document.querySelector('.focus-reminders').textContent.includes('Notification delivery uncertain'));
  const retry=[...f.document.querySelectorAll('.reminder-meta button')].find(b=>b.textContent==='Retry notification');assert.ok(retry.title.includes('already received'));assert.equal(retry.disabled,false);
  f.reminders({...v,notificationsEnabled:false});assert.equal([...f.document.querySelectorAll('.reminder-meta button')].find(b=>b.textContent==='Retry notification').disabled,true);
 }finally{await f.close()}
});

test('원래 세션이 사라진 저장 리마인드는 전체에서만 남기고 설정 범위에 섞지 않는다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents[0].tool=null;
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await f.window.orca.plugin.request('pod.reminders.change',{action:'pin',workspaceId:w.id,sessionKey:w.agents[0].key,title:'Remember original'});
  f.emit({at:30,repos:[],workspaces:{},statuses:[]});
  const updated=await f.window.orca.plugin.request('pod.reminders.view',{});f.reminders(updated);
  assert.ok(f.document.querySelector('.reminder-target').disabled);assert.ok(f.document.querySelector('.focus-reminders').textContent.includes('Original session unavailable'));
  changeSetting(f,'focusScope','configured');assert.equal(f.document.querySelector('.focus-reminders'),null);
  changeSetting(f,'focusScope','all');assert.ok(f.document.querySelector('.reminder-row'));
 }finally{await f.close()}
});


test('집중에는 이전 그래프의 대상 맥락이나 범위 밖 주제 분류안을 끌어오지 않는다',async()=>{
 const f=await fixture('ko');try{
  f.document.querySelector('.gc-head').click();assert.ok(f.document.querySelector('.dk-context-head'));
  f.control({topicPlan:{repoId:'unrelated-repo',topics:[],assignments:[]}});assert.equal(f.document.querySelector('.dk-topic-proposal'),null);
  selectView(f,'집중');assert.equal(f.document.querySelector('.dk-context-head'),null);assert.equal(f.document.querySelector('.dk-topic-proposal'),null);
  selectView(f,'그래프');assert.ok(f.document.querySelector('.dk-context-head'));assert.equal(f.document.querySelector('.dk-topic-proposal'),null);
  assert.ok(controlAction(f,'unrelated-repo 주제 분류안 검토',false));
 }finally{await f.close()}
});

test('최신 답변은 한 줄이고 과거 대화와 브리핑은 단일 기록에서 읽던 항목을 유지한다',async()=>{
 const note={id:'brief',scopeKey:'all',label:'전체 작업',answer:'지난 자동 보고서\n\n- 보관할 내용',at:10,fingerprint:'v1',workspaceIds:[w.id]};
 const watch={settings:{intervalMinutes:0,changes:false,scopeMode:'all'},notes:[note],error:null,saving:false};
 const f=await fixture('ko',{'mock-new-user':true,'mock-watch':watch});try{
  const items=[{k:'user',text:'이전 질문',at:1},{k:'text',text:'이전 답변',at:2},{k:'user',text:'지금 질문',at:Date.now()-2},{k:'text',text:'## 최신 근거\n\n'+('**검증 결과**를 읽어주세요.\n\n'.repeat(60)),at:Date.now()-1}];
  f.control({items,watch,rev:1});
  assert.equal(f.document.querySelector('.focus-records,.focus-conversation,.control-history,.control-briefings,.control-answer'),null);
  assert.ok(f.document.querySelector('.control-response').textContent.includes('검증 결과'));assert.equal(f.document.querySelector('.dk-chat').textContent.includes('이전 답변'),false);
  const area=f.document.querySelector('.dk-composer textarea');area.value='보존할 초안';area.dispatchEvent(new f.window.Event('input'));
  f.document.querySelector('.control-response').click();assert.ok(f.document.querySelector('.control-record-content .md strong'));
  f.document.querySelector('.records-back').click();assert.equal(f.document.querySelectorAll('.record-row').length,3);
  f.document.querySelector('[data-record-key="watch:brief"]').click();assert.ok(f.document.querySelector('.control-record-content').textContent.includes(note.answer.split('\n')[0]));
  f.document.querySelector('.control-record-list').scrollTop=110;
  f.control({items,watch:{...watch,notes:[{...note,answer:'수정된 브리핑 본문'}]},rev:2});
  assert.ok(f.document.querySelector('.control-record-content').textContent.includes('수정된 브리핑 본문'));assert.equal(f.document.querySelector('.control-record-list').scrollTop,110);assert.equal(area.value,'보존할 초안');
  assert.equal(f.document.querySelector('.control-content').contains(f.document.querySelector('.dk-composer')),false);
 }finally{await f.close()}
});


test('그래프의 접힌 주제에 표시할 상태가 없으면 빈 범례 박스를 숨긴다',async()=>{
 const f=await fixture('en');try{
  const legend=f.document.querySelector('.graph-legend');assert.ok(legend.childElementCount>0);assert.equal(legend.hidden,false);
  f.document.querySelector('.g-bar > button').click();await wait(()=>!legend.childElementCount);assert.equal(legend.hidden,true);
  const css=f.document.createElement('style');css.textContent=readFileSync('src/panel/style.css','utf8');f.document.head.append(css);
  assert.equal(f.window.getComputedStyle(legend).display,'none');
  f.document.querySelector('.g-bar > button').click();await wait(()=>legend.childElementCount>0);assert.equal(legend.hidden,false);assert.notEqual(f.window.getComputedStyle(legend).display,'none');
 }finally{await f.close()}
});

test('완료로 지정한 세션만 접고 전체 개수와 표시·접힌 세션이 일치한다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents[0].state='done';
 const completed={...structuredClone(w),id:'completed',status:'completed',agents:Array.from({length:171},(_,i)=>({...w.agents[0],key:`done-${i}`,title:`Done ${i}`,state:'done'}))};source.workspaces.completed=completed;
 const f=await fixture('en',{'mock-new-user':true},source);try{
  assert.equal(f.document.querySelector('[data-flow-session="'+w.agents[0].key+'"]').dataset.group,'open');
  const folded=f.document.querySelector('.flow-completed');assert.equal(folded.open,false);assert.equal(folded.querySelectorAll('.flow-work').length,171);
  assert.equal(f.document.querySelectorAll('.flow-work').length,172);assert.ok(f.document.querySelector('.focus-map-heading').textContent.includes('172 sessions'));
  f.document.querySelector('.focus-all-work').open=true;
  folded.open=true;const changed=structuredClone(source);changed.workspaces.completed.agents[0].lastMessage='Updated';f.emit(changed);assert.equal(f.document.querySelector('.flow-completed').open,true);
  assert.equal(f.document.querySelectorAll('.flow-work[tabindex="0"]').length,1);
 }finally{await f.close()}
});


test('그래프의 오래된 답변은 기록에만 남고 관제는 내용만큼의 높이를 쓴다',async()=>{
 const f=await fixture('en');try{
  f.document.querySelector('.dk-fold').click();f.control({items:[{k:'user',text:'Old request',at:1},{k:'tool',id:'t',name:'pod_sessions',detail:'',at:2},{k:'text',text:'Old response',at:3},{k:'note',text:'Interrupted response',at:4}],rev:2});
  assert.equal(f.document.querySelector('.dk-chat').hidden,true);assert.equal(f.document.querySelector('.dk-chat').textContent,'');
  const css=f.document.createElement('style');css.textContent=readFileSync('src/panel/style.css','utf8');f.document.head.append(css);
  assert.equal(f.window.getComputedStyle(f.document.querySelector('.workspace-shell')).getPropertyValue('grid-template-rows').trim(),'minmax(100px,1fr) auto');
  f.document.querySelector('.dk-records').click();f.document.querySelector('.record-row').click();assert.ok(f.document.querySelector('.control-record-content').textContent.includes('Old response'));assert.ok(f.document.querySelector('.control-record-content').textContent.includes('Interrupted response'));assert.equal(f.document.querySelector('.record-tools').open,false);
 }finally{await f.close()}
});


test('집중은 질문이 없어도 열린 첫 세션을 선택하고 다음 업무를 순환한다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents[0].tool=null;source.workspaces[w.id].agents[0].state='idle';
 source.workspaces.second={...structuredClone(w),id:'second',name:'Second task',agents:[{...w.agents[0],key:'second-session',title:'Second session',state:'idle',tool:null,updatedAt:10}]};
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>!!f.document.querySelector('.focus-task-card[data-selected-workspace]'));
  const first=f.document.querySelector('.focus-task-card');assert.equal(first.dataset.selectedWorkspace,w.id);assert.equal(first.dataset.selectedSession,w.agents[0].key);
  f.document.querySelector('.task-next').click();await wait(()=>f.document.querySelector('.focus-task-card').dataset.selectedWorkspace==='second');
  f.document.querySelector('.task-next').click();await wait(()=>f.document.querySelector('.focus-task-card').dataset.selectedWorkspace===w.id);
  assert.equal(f.calls.some(c=>/session.send|control.send/.test(c.name)),false);
 }finally{await f.close()}
});

test('집중 세션 입력은 정확한 주소로만 보내고 전역 관제 초안과 분리한다',async()=>{
 const f=await fixture('en',{'mock-new-user':true});try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));const area=f.document.querySelector('.dk-composer textarea');
  area.value='Send directly';area.dispatchEvent(new f.window.Event('input'));f.document.querySelector('.send').click();
  await wait(()=>f.calls.some(c=>c.name==='pod.session.send'));
  const sent=f.calls.find(c=>c.name==='pod.session.send');assert.deepEqual(JSON.parse(JSON.stringify(sent.input)),{id:sent.input.id,workspaceId:w.id,sessionKey:w.agents[0].key,text:'Send directly'});assert.equal(area.value,'');assert.equal(f.calls.some(c=>c.name==='pod.control.send'),false);
  area.value='Session draft';area.dispatchEvent(new f.window.Event('input'));f.document.querySelector('.dk-focus-scope').click();assert.equal(area.value,'');
  area.value='Global draft';area.dispatchEvent(new f.window.Event('input'));f.document.querySelector('.send').click();await wait(()=>f.calls.some(c=>c.name==='pod.control.send'));
  f.document.querySelector('.dk-focus-scope').click();assert.equal(area.value,'Session draft');
 }finally{await f.close()}
});

test('세션 전송의 불명확 영수증과 사라진 선택 대상은 초안을 보존하고 대체 전송하지 않는다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents.push({...w.agents[0],key:'sibling',title:'Sibling',tool:null,state:'idle'});
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));const area=f.document.querySelector('.dk-composer textarea');
  f.sessionReceipt('uncertain');area.value='Keep on uncertain';area.dispatchEvent(new f.window.Event('input'));f.document.querySelector('.send').click();await wait(()=>!f.document.querySelector('.dk-error').hidden);assert.equal(area.value,'Keep on uncertain');assert.equal(f.calls.filter(c=>c.name==='pod.session.send').length,1);
  f.document.querySelector('[data-flow-session=sibling]').click();area.value='Never reroute';area.dispatchEvent(new f.window.Event('input'));
  const removed=structuredClone(source);removed.workspaces[w.id].agents=removed.workspaces[w.id].agents.filter(a=>a.key!=='sibling');f.emit(removed);assert.equal(area.value,'Never reroute');
  f.document.querySelector('.send').click();await new Promise(resolve=>setTimeout(resolve,20));assert.equal(f.calls.filter(c=>c.name==='pod.session.send').length,1);assert.equal(area.value,'Never reroute');
 }finally{await f.close()}
});

test('새 결재 알림은 고른 열린 업무를 바꾸지 않고 인박스 읽음은 완료 처리가 아니다',async()=>{
 const source=snapshot();source.workspaces.other={...structuredClone(w),id:'other',name:'Other',agents:[{...w.agents[0],key:'other-session',title:'Other session',tool:null,state:'idle'}]};
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));f.document.querySelector('[data-flow-session=other-session]').click();
  const item={id:'attention',workspaceId:w.id,sessionKey:w.agents[0].key,kind:'question',title:'Need review'};f.attention({current:item,items:[item],recent:[],snoozed:0});
  assert.equal(f.document.querySelector('.focus-task-card').dataset.selectedWorkspace,'other');
  await f.inbox({id:'reply-1',kind:'reply',title:'New reply',body:'Read this',workspaceId:'other',sessionKey:'other-session',at:30});
  f.document.querySelector('.inbox-open').click();await wait(()=>!!f.document.querySelector('[data-inbox-id=reply-1]'));
  const row=f.document.querySelector('[data-inbox-id=reply-1]');assert.equal(row.dataset.read,'false');row.querySelector('.inbox-mark').click();await wait(()=>f.document.querySelector('[data-inbox-id=reply-1]').dataset.read==='true');
  const read=f.document.querySelector('.inbox-read');read.open=true;await f.inbox({id:'reply-2',kind:'reply',title:'Another reply',body:'Still open',workspaceId:'other',sessionKey:'other-session',at:31});await wait(()=>!!f.document.querySelector('[data-inbox-id=reply-2]'));assert.equal(f.document.querySelector('.inbox-read').open,true);
  assert.equal(source.workspaces.other.status,'in-progress');assert.ok(f.document.querySelector('.inbox-requests').textContent.includes('Need review'));
 }finally{await f.close()}
});

test('완료되지 않은 done 세션은 열린 업무에 남고 workspace completed만 집중에서 빠진다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents[0].state='done';source.workspaces[w.id].agents[0].tool=null;
 source.workspaces.completed={...structuredClone(w),id:'completed',name:'Completed task',status:'completed',agents:[{...w.agents[0],key:'completed-session',title:'Completed session',state:'done',tool:null}]};
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));assert.equal(f.document.querySelector('.focus-task-card').dataset.selectedWorkspace,w.id);
  assert.equal(f.document.querySelector('.focus-task-card').dataset.selectedSession,w.agents[0].key);
  assert.equal(f.document.querySelectorAll('.task-preview').length,0);assert.equal(f.document.querySelector('.task-next').disabled,true);
  assert.equal(!!f.document.querySelector('.focus-task-card[data-selected-workspace="completed"]'),false);
 }finally{await f.close()}
});

test('작업 목록 키보드는 행을 옮기되 Escape로 다음 업무로 바꾸지 않고 현재 초안 입력으로 돌아온다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents.push({...w.agents[0],key:'second',title:'Second session',state:'idle',tool:null});
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>f.document.querySelectorAll('.flow-work').length===2);const area=f.document.querySelector('.dk-composer textarea');area.value='Keep first draft';area.dispatchEvent(new f.window.Event('input'));
  const selected=f.document.querySelector('.flow-work[aria-pressed=true]');selected.focus();
  f.document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(f.document.activeElement===area,true);assert.equal(f.document.querySelector('.focus-task-card').dataset.selectedSession,w.agents[0].key);assert.equal(area.value,'Keep first draft');
 }finally{await f.close()}
});

test('집중과 그래프를 바로 오가도 각각의 초안과 집중 세션 주소를 보존한다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents.push({...w.agents[0],key:'second',title:'Second session',state:'idle',tool:null});
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));const area=f.document.querySelector('.dk-composer textarea');
  area.value='First focus draft';area.dispatchEvent(new f.window.Event('input'));
  f.document.querySelector('[data-flow-session=second]').click();area.value='Second focus draft';area.dispatchEvent(new f.window.Event('input'));
  selectView(f,'Graph');area.value='Graph draft';area.dispatchEvent(new f.window.Event('input'));
  selectView(f,'Focus');assert.equal(area.value,'Second focus draft');assert.equal(f.document.querySelector('.focus-task-card').dataset.selectedSession,'second');
  f.document.querySelector('[data-flow-session="'+w.agents[0].key+'"]').click();assert.equal(area.value,'First focus draft');
  selectView(f,'Graph');assert.equal(area.value,'Graph draft');
 }finally{await f.close()}
});

test('설정 범위를 레포·주제·상태로 좁혀도 작성 중인 집중 세션과 초안을 바꾸지 않는다',async()=>{
 const source=snapshot();source.workspaces[w.id].topic='build';source.repos[0].topics=[{id:'build',name:'Build',keywords:[]}];
 const other={...structuredClone(w),id:'other',repoId:'other-repo',repo:'Other',topic:'design',agents:[{...w.agents[0],key:'other-session',state:'idle',tool:null}]};source.workspaces.other=other;source.repos.push({id:'other-repo',name:'Other',topics:[{id:'design',name:'Design',keywords:[]}],workspaceIds:['other']});
 const f=await fixture('en',{'mock-new-user':true,'pod.prefs':{view:'focus',repo:w.repoId,lang:'en',hidden:['in-progress'],focusScope:'all'}},source);try{
  const area=f.document.querySelector('.dk-composer textarea');area.value='Pinned while filtering';area.dispatchEvent(new f.window.Event('input'));
  changeSetting(f,'focusScope','configured');await wait(()=>f.document.querySelector('.focus-task-card').dataset.selectedSession===w.agents[0].key);
  assert.equal(area.value,'Pinned while filtering');assert.equal(f.document.querySelectorAll('[data-flow-session="other-session"]').length,0);
  scopeMode(f,'topic');openSettings(f);const topic=f.document.querySelector('[data-topic-scope=\'["build"]\']');assert.ok(topic);topic.click();closeSettings(f);
  assert.equal(f.document.querySelector('.focus-task-card').dataset.selectedSession,w.agents[0].key);assert.equal(area.value,'Pinned while filtering');
 }finally{await f.close()}
});

test('형제 세션은 초안과 정확한 주소를 분리하고 전송 대기 중 선택을 잠근다',async()=>{
 const source=snapshot();source.workspaces[w.id].agents.push({...w.agents[0],key:'sibling',title:'Sibling session',state:'idle',tool:null});
 const f=await fixture('en',{'mock-new-user':true},source);try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));const area=f.document.querySelector('.dk-composer textarea');
  area.value='First draft';area.dispatchEvent(new f.window.Event('input'));f.document.querySelector('[data-flow-session=sibling]').click();area.value='Sibling draft';area.dispatchEvent(new f.window.Event('input'));
  f.deferSend();f.document.querySelector('.send').click();await wait(()=>f.calls.some(c=>c.name==='pod.session.send'));
  f.document.querySelector('[data-flow-session="'+w.agents[0].key+'"]').click();assert.equal(f.document.querySelector('.focus-task-card').dataset.selectedSession,'sibling');
  const sent=f.calls.find(c=>c.name==='pod.session.send');assert.equal(sent.input.workspaceId,w.id);assert.equal(sent.input.sessionKey,'sibling');
  f.finishSend(new Error('held failure'));await wait(()=>!f.document.querySelector('.dk-error').hidden);assert.equal(area.value,'Sibling draft');
  f.document.querySelector('[data-flow-session="'+w.agents[0].key+'"]').click();assert.equal(area.value,'First draft');
 }finally{await f.close()}
});

test('전역 집중 초안 중 새 세션이 와도 자동 선택하거나 다른 세션으로 전송하지 않는다',async()=>{
 const f=await fixture('en',{'mock-new-user':true});try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));const area=f.document.querySelector('.dk-composer textarea');f.document.querySelector('.dk-focus-scope').click();
  area.value='Keep global request';area.dispatchEvent(new f.window.Event('input'));const changed=snapshot();changed.workspaces[w.id].agents.push({...w.agents[0],key:'arrived',title:'Arrived session',state:'idle',tool:null});f.emit(changed);
  await wait(()=>!!f.document.querySelector('[data-flow-session=arrived]'));assert.equal(area.value,'Keep global request');f.document.querySelector('.send').click();await wait(()=>f.calls.some(c=>c.name==='pod.control.send'));
  const sent=f.calls.find(c=>c.name==='pod.control.send');assert.deepEqual(JSON.parse(JSON.stringify(sent.input.scope.targets)),[]);assert.equal(f.calls.some(c=>c.name==='pod.session.send'),false);
 }finally{await f.close()}
});

test('불명확한 세션 재전송은 같은 요청 ID와 저장한 첨부를 재사용한다',async()=>{
 const f=await fixture('en',{'mock-new-user':true});try{
  await wait(()=>!!f.document.querySelector('.focus-task-card'));const area=f.document.querySelector('.dk-composer textarea');area.value='Retry with image';area.dispatchEvent(new f.window.Event('input'));
  const file=new f.window.File(['image bytes'],'proof.png',{type:'image/png'});const paste=new f.window.Event('paste',{bubbles:true});Object.defineProperty(paste,'clipboardData',{value:{files:[file],getData:()=>''}});area.dispatchEvent(paste);
  f.sessionReceipt('uncertain');f.document.querySelector('.send').click();await wait(()=>!f.document.querySelector('.dk-error').hidden);const first=f.calls.find(c=>c.name==='pod.session.send');assert.equal(f.savedImages(),1);
  f.sessionReceipt('accepted');f.document.querySelector('.send').click();await wait(()=>f.calls.filter(c=>c.name==='pod.session.send').length===2);const second=f.calls.filter(c=>c.name==='pod.session.send')[1];
  assert.equal(second.input.id,first.input.id);assert.equal(second.input.text,first.input.text);assert.equal(f.savedImages(),1);
 }finally{await f.close()}
});

test('Work Run은 기존 활성 설정이 있어도 그래프와 집중에서 제거한다',async()=>{
 const f=await fixture('en');try{
  await f.games.configure({enabled:true,race:true,bombs:true});await f.refreshGames();
  assert.equal(f.document.querySelector('.work-run'),null);assert.ok(f.document.querySelector('.graph-wrap'));
  openSettings(f);f.document.querySelector('[data-settings-tab=games]').click();assert.equal(f.document.querySelector('[data-setting=race]'),null);assert.equal(f.document.querySelector('[data-setting=theme]'),null);assert.ok(f.document.querySelector('[data-setting=timerEnabled]'));closeSettings(f);
  selectView(f,'Focus');assert.equal(f.document.querySelector('.work-run'),null);
 }finally{await f.close()}
});

test('알림은 접힌 본문과 전체 읽음을 제공하고 실패 시 읽음으로 바꾸지 않으며 요청은 남긴다',async()=>{
 const f=await fixture('en',{'mock-new-user':true});try{
  const request={id:'approval',kind:'approval',title:'Need approval',workspaceId:w.id,sessionKey:w.agents[0].key};f.attention({current:request,items:[request],recent:[],snoozed:0});
  for(const id of ['one','two'])await f.inbox({id,kind:'reply',title:'Reply',body:'Long response '.repeat(100),workspaceId:w.id,sessionKey:w.agents[0].key,at:30});
  f.document.querySelector('.inbox-open').click();await wait(()=>f.document.querySelectorAll('.inbox-item').length===2);
  assert.equal(f.document.querySelector('.inbox-item-body').open,false);assert.ok(f.document.querySelector('.inbox-preview').textContent.length<=180);
  f.fail(true);f.document.querySelector('.inbox-mark-all').click();await wait(()=>!!f.document.querySelector('.inbox-error'));assert.equal(f.document.querySelectorAll('.inbox-item[data-read=false]').length,2);
  f.fail(false);f.document.querySelector('.inbox-mark-all').click();await wait(()=>f.document.querySelectorAll('.inbox-item[data-read=false]').length===0);
  assert.ok(f.document.querySelector('.inbox-requests').textContent.includes('Need approval'));assert.equal(f.document.querySelector('.inbox-mark-all').disabled,true);
  assert.equal(f.calls.some(c=>/setStatus|session.send|control.send/.test(c.name)),false);
 }finally{await f.close()}
});

test('날짜 기록에서 집중을 누르면 현재로 돌아와 입력을 재개할 수 있다',async()=>{
 const f=await fixture('en');try{
  f.document.querySelector('.progress-today').click();await wait(()=>f.document.querySelector('.progress-strip').dataset.history==='true');
  const focus=f.document.querySelector('.main-views [data-view=focus]');assert.equal(focus.disabled,false);focus.click();
  await wait(()=>!!f.document.querySelector('.focus-task-card'));assert.equal(f.document.querySelector('.task-compose').disabled,false);
  selectView(f,'Graph');assert.equal(f.document.querySelector('.progress-strip').dataset.history,'false');
  f.document.querySelector('.progress-today').click();await wait(()=>f.document.querySelector('.progress-strip').dataset.history==='true');
  await f.inbox({id:'history-reply',kind:'reply',title:'Reply',body:'Continue current work',workspaceId:w.id,sessionKey:w.agents[0].key,at:50});
  f.document.querySelector('.inbox-open').click();await wait(()=>!!f.document.querySelector('[data-inbox-id=history-reply]'));
  f.document.querySelector('[data-inbox-id=history-reply] .inbox-item-actions button').click();await wait(()=>!!f.document.querySelector('.focus-task-card'));assert.equal(f.document.querySelector('.task-compose').disabled,false);
  assert.equal(f.calls.some(c=>/session.send|control.send|launchAgent/.test(c.name)),false);
 }finally{await f.close()}
});

test('설정 종류 탭은 키보드로 이동하며 게임 설정은 실제 저장 후에만 적용된다',async()=>{
 const f=await fixture('en');try{
  openSettings(f);const general=f.document.querySelector('[data-settings-tab=general]');assert.equal(general.getAttribute('aria-selected'),'true');general.dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'End',bubbles:true}));assert.equal(f.document.querySelector('[data-settings-tab=games]').getAttribute('aria-selected'),'true');assert.equal(f.document.querySelectorAll('.settings-tab-panel:not([hidden])').length,1);
  const setting=f.document.querySelector('[data-setting=timerEnabled]');f.fail(true);setting.value='true';setting.dispatchEvent(new f.window.Event('change'));await wait(()=>!setting.disabled);assert.equal(f.stored['pod.games.v1'],undefined);f.fail(false);setting.value='true';setting.dispatchEvent(new f.window.Event('change'));await wait(()=>f.stored['pod.games.v1']?.settings.bombs===true);const minutes=f.document.querySelector('[data-setting=budgetMinutes]');assert.equal(minutes.type,'number');minutes.value='37';minutes.dispatchEvent(new f.window.Event('change'));await wait(()=>f.stored['pod.games.v1']?.settings.budgetMinutes===37);const invalid=f.document.querySelector('[data-setting=budgetMinutes]');invalid.value='0';invalid.dispatchEvent(new f.window.Event('change'));assert.equal(f.stored['pod.games.v1'].settings.budgetMinutes,37);
  f.document.querySelector('.settings-back').click();await wait(()=>!f.document.querySelector('.settings-page'));assert.ok(f.document.querySelector('.graph-wrap'));assert.equal(f.calls.some(c=>/session.send|control.send/.test(c.name)),false)
 }finally{await f.close()}
});

test('폭탄은 이전 idle에 나타나지 않고 새 요청의 답변 뒤 카드 전체와 접힌 라벨에만 표시된다',async()=>{
 const source=snapshot();source.at=Date.now()-180000;source.workspaces[w.id].agents[0].state='idle';source.workspaces[w.id].agents[0].tool=null;
 const f=await fixture('en',{},source);try{
  await f.games.configure({...{enabled:true,bombs:true,fire:true,budgetMinutes:1}},source.at);await f.refreshGames();assert.equal(f.document.querySelector('.work-run'),null);assert.equal(f.document.querySelector('.game-bomb'),null);
  const working=structuredClone(source);working.at+=1000;working.workspaces[w.id].agents[0].prompt='New request';working.workspaces[w.id].agents[0].state='working';f.emit(working);await f.refreshGames();assert.equal(f.document.querySelector('.game-bomb'),null);
  const idle=structuredClone(working);idle.at+=1000;idle.workspaces[w.id].agents[0].state='idle';idle.workspaces[w.id].agents[0].lastMessage='Finished new request';f.emit(idle);await f.refreshGames();await wait(()=>!!f.document.querySelector('.gc.game-bomb-expired'));assert.ok(f.document.querySelector('.game-bomb-rim rect[pathLength="100"]'));assert.match(f.document.querySelector('.game-timer-readout').textContent,/min overdue/);assert.ok(f.document.querySelector('.gc.timer-burning>.timer-fire'));assert.equal(f.document.querySelector('.gc-sess .game-timer-readout'),null);assert.equal(f.document.querySelector('.gc').querySelectorAll('.game-timer-readout').length,1);assert.ok(f.document.querySelector('.gc>.game-timer-summary>.game-timer-readout'));assert.ok(f.document.querySelector('.gh.timer-burning>.timer-fire'));assert.equal(f.document.querySelector('.gc-sess>.timer-fire'),null);assert.equal(f.document.querySelector('.game-bomb-burst'),null);assert.equal(f.document.querySelector('.timer-fire').getAttribute('aria-hidden'),'true');const overdue=f.document.querySelector('.game-timer-readout').textContent;await f.games.configure({fire:false});await f.refreshGames();await wait(()=>!f.document.querySelector('.timer-fire'));assert.equal(f.document.querySelector('.game-timer-readout').textContent,overdue);assert.ok(f.document.querySelector('.game-group-alert.expired'));await f.games.configure({fire:true});await f.refreshGames();await wait(()=>!!f.document.querySelector('.timer-fire'));assert.equal(f.document.querySelector('.game-bomb').style.getPropertyValue('--bomb-left'),'');assert.ok(f.document.querySelector('[data-game-group]:not([hidden])'));assert.equal(f.calls.some(c=>/setStatus|session.send|control.send/.test(c.name)),false);
  await f.games.configure({reducedMotion:true});await f.refreshGames();await wait(()=>!!f.document.querySelector('.timer-fire-still>.timer-fire'));
  const resumed=structuredClone(idle);resumed.at+=1000;resumed.workspaces[w.id].agents[0].state='working';f.emit(resumed);await f.refreshGames();await wait(()=>!f.document.querySelector('.timer-fire'));assert.equal(f.document.querySelector('.timer-burning'),null);
 }finally{await f.close()}
});


test('게임 데이터가 응답하지 않아도 기본 그래프와 입력은 먼저 표시한다',async()=>{
 const f=await fixture('en',{'mock-games-pending':true});try{assert.ok(f.document.querySelector('.graph-wrap'));assert.ok(f.document.querySelector('.gc'));assert.ok(f.document.querySelector('.dk-composer textarea'));assert.equal(f.document.querySelectorAll('.main-views button').length,2);assert.equal(f.calls.some(c=>/session.send|control.send/.test(c.name)),false)}finally{await f.close()}
});

test('남은 시간이 적은 카드만 흔들고 동작 줄이기와 비활성화 시 경고를 정리한다',async()=>{
 const source=snapshot();source.at=Date.now()-55000;source.workspaces[w.id].agents[0].state='idle';source.workspaces[w.id].agents[0].tool=null;
 const f=await fixture('en',{},source);try{
  await f.games.configure({enabled:true,bombs:true,budgetMinutes:1},source.at);await f.refreshGames();
  const working=structuredClone(source);working.at+=1000;working.workspaces[w.id].agents[0].prompt='New urgent request';working.workspaces[w.id].agents[0].state='working';f.emit(working);await f.refreshGames();
  const idle=structuredClone(working);idle.at+=1000;idle.workspaces[w.id].agents[0].state='idle';idle.workspaces[w.id].agents[0].lastMessage='New reply';f.emit(idle);await f.refreshGames();
  await wait(()=>!!f.document.querySelector('.game-bomb-critical'));assert.match(f.document.querySelector('.game-timer-readout').textContent,/min left/);assert.equal(f.document.querySelector('.timer-fire'),null);assert.ok(f.document.querySelector('.gc .game-timer-readout'));assert.equal(f.document.querySelector('.gc-sess .game-timer-readout'),null);assert.ok(f.document.querySelector('.gh.game-group-warning'));assert.equal(f.document.querySelector('.game-group-alert').closest('foreignObject').getAttribute('overflow'),'visible');assert.ok(f.document.querySelector('.game-group-alert:not([hidden])'));
  await f.games.configure({reducedMotion:true});await f.refreshGames();await wait(()=>!f.document.querySelector('.game-bomb-critical'));assert.ok(f.document.querySelector('.game-bomb-rim'));
  await f.games.configure({bombs:false});await f.refreshGames();await wait(()=>!f.document.querySelector('.game-bomb'));assert.equal(f.document.querySelector('.game-bomb-rim'),null);assert.equal(f.document.querySelector('.game-group-warning'),null);
 }finally{await f.close()}
});

test('새 설정 배지는 해당 탭을 확인하고 저장한 뒤에만 지워지며 재접속해도 유지된다',async()=>{
 const f=await fixture('en');let saved;try{
  assert.equal(f.document.querySelector('.settings-open .settings-new-count').textContent,'1');
  openSettings(f);assert.equal(f.document.querySelector('[data-settings-new=games]').textContent,'1');assert.ok(f.document.querySelector('.settings-feature-new [data-setting=fire]'));
  f.fail(true);f.document.querySelector('[data-settings-tab=games]').click();await new Promise(r=>setTimeout(r,20));assert.ok(f.document.querySelector('.settings-open .settings-new-count'));assert.equal(f.stored['pod.settings.seen.v1'],undefined);
  f.fail(false);f.document.querySelector('[data-settings-tab=general]').click();f.document.querySelector('[data-settings-tab=games]').click();await wait(()=>f.stored['pod.settings.seen.v1']?.includes('timer-fire-v1'));assert.equal(f.document.querySelector('.settings-open .settings-new-count'),null);assert.equal(f.document.querySelector('[data-settings-new=games]').hidden,true);
  const toggle=f.document.querySelector('[data-setting=fire]');assert.equal(toggle.value,'false');toggle.value='true';toggle.dispatchEvent(new f.window.Event('change'));await wait(()=>f.stored['pod.games.v1']?.settings.fire===true);saved=structuredClone(f.stored);
 }finally{await f.close()}
 const reopened=await fixture('en',saved);try{assert.equal(reopened.document.querySelector('.settings-open .settings-new-count'),null);openSettings(reopened);assert.equal(reopened.document.querySelector('.settings-feature-new'),null);assert.equal(reopened.document.querySelector('[data-setting=fire]').value,'true')}finally{await reopened.close()}
});
