import { assert, test } from "orca/testing";
import {
  AttentionRepository,
  ATTENTION_KEY,
  attentionChange,
} from "./attention";
import type { Snapshot, WorkspaceView } from "./model";
const a = (p: any = {}) => ({
  key: "s",
  type: "claude",
  state: "idle",
  title: "Session",
  prompt: "",
  lastMessage: "",
  tool: null,
  since: 1,
  updatedAt: 1,
  subagents: 0,
  surface: "chat",
  terminal: null,
  interrupted: false,
  ...p,
});
const w = (p: any = {}) =>
  ({
    id: "w",
    workspaceId: null,
    name: "Work",
    repoId: "r",
    repo: "Repo",
    path: "",
    branch: "main",
    status: "in-progress",
    parentId: null,
    childIds: [],
    isMain: false,
    pinned: false,
    unread: false,
    activity: "active",
    lastActivityAt: 1,
    liveTerminals: 0,
    terminals: [],
    topic: null,
    pr: null,
    comment: "",
    agents: [a()],
    ...p,
  }) as WorkspaceView;
const s = (works: WorkspaceView[]) =>
  ({
    at: 1,
    repos: [],
    workspaces: Object.fromEntries(works.map((x) => [x.id, x])),
    statuses: [],
  }) as Snapshot;
const q = {
  name: "AskUserQuestion",
  input: JSON.stringify({
    questions: [{ question: "Choose?", options: [{ label: "A" }] }],
  }),
};
const storage = () => {
  const data = new Map<string, unknown>();
  let writes = 0;
  return {
    data,
    get writes() {
      return writes;
    },
    get: async (k: string) => structuredClone(data.get(k)),
    set: async (k: string, v: unknown) => {
      writes++;
      data.set(k, structuredClone(v));
    },
  };
};
test("실제 승인·질문·멈춘 PR 실패만 순서에 넣고 일반 대기와 작업 중 조사는 뺀다", async () => {
  const d = storage(),
    r = new AttentionRepository(d);
  const v = await r.view(
    s([
      w({ id: "a", agents: [a({ state: "blocked" })] }),
      w({ id: "q", agents: [a({ state: "waiting", tool: q })] }),
      w({
        id: "f",
        pr: {
          number: 1,
          state: "open",
          title: "Fail",
          url: "",
          checks: "failure",
        },
      }),
      w({ id: "wait", agents: [a({ state: "waiting" })] }),
      w({
        id: "busy",
        agents: [a({ state: "working" })],
        pr: {
          number: 2,
          state: "open",
          title: "Fail",
          url: "",
          checks: "failure",
        },
      }),
    ]),
    10,
  );
  assert.deepEqual(
    v.items.map((x) => x.kind),
    ["approval", "question", "checks"],
  );
});
test("보류·숨김·다음은 현재 항목에서만 작동하고 다른 질문은 새 항목이다", async () => {
  const d = storage(),
    r = new AttentionRepository(d),
    work = w({ agents: [a({ state: "waiting", tool: q })] }),
    source = s([work]);
  let v = await r.view(source, 10),
    id = v.current!.id;
  v = await r.change({ id, action: "snooze", minutes: 5 }, source, 20);
  assert.equal(v.current, null);
  assert.equal(v.snoozed, 1);
  v = await r.change({ id, action: "dismiss" }, source, 30);
  assert.equal(v.recent[0].state, "dismissed");
  work.agents[0].tool = {
    ...q,
    input: JSON.stringify({
      questions: [{ question: "Different?", options: [] }],
    }),
  };
  v = await r.view(source, 40);
  assert.notEqual(v.current?.id, id);
  assert.throws(() => attentionChange({ id: "x", action: "snooze" }));
});
test("다음은 종류와 관계없이 나머지를 먼저 보여 주고, 변동 없는 poll은 다시 저장하지 않는다", async () => {
  const d = storage(),
    r = new AttentionRepository(d),
    source = s([
      w({ id: "one", agents: [a({ state: "blocked" })] }),
      w({ id: "two", agents: [a({ state: "waiting", tool: q })] }),
    ]);
  let v = await r.view(source, 10),
    first = v.current!.id,
    writes = d.writes;
  await r.view(source, 11);
  assert.equal(d.writes, writes);
  v = await r.change({ id: first, action: "next" }, source, 12);
  assert.notEqual(v.current?.id, first);
  assert.equal(v.current?.kind, "question");
  let rejected = false;
  try {
    await r.change({ id: first, action: "next" }, source, 13);
  } catch {
    rejected = true;
  }
  assert.equal(rejected, true);
});
test("신호 소멸과 전달 영수증은 완료를 주장하지 않고, 응답 관측과 저장 실패 복구를 기록한다", async () => {
  const d = storage(),
    r = new AttentionRepository(d),
    work = w({ agents: [a({ state: "blocked", lastMessage: "before" })] }),
    source = s([work]),
    id = (await r.view(source, 1)).current!.id;
  await r.recordDelivery(id, "sending", source, 2);
  let v = await r.recordDelivery(id, "accepted", source, 3);
  assert.equal(v.current, null);
  assert.equal(v.recent[0].deliveryStatus, "accepted");
  assert.equal(work.status, "in-progress");
  work.agents[0].state = "idle";
  work.agents[0].lastMessage = "after";
  v = await r.view(source, 4);
  const stored = v.recent.find((x) => x.id === id);
  assert.equal(stored?.state, "resolved");
  assert.equal(stored?.deliveryStatus, "response-observed");
  let fail = false;
  const flaky = {
    get: d.get,
    set: async (k: string, value: unknown) => {
      if (fail) throw new Error("fail");
      return d.set(k, value);
    },
  };
  const rollback = new AttentionRepository(flaky),
    source2 = s([w({ agents: [a({ state: "blocked" })] })]);
  let current = (await rollback.view(source2, 5)).current!;
  fail = true;
  let rejected = false;
  try {
    await rollback.change({ id: current.id, action: "dismiss" }, source2, 6);
  } catch {
    rejected = true;
  }
  assert.equal(rejected, true);
  fail = false;
  assert.equal((await rollback.view(source2, 7)).current?.id, current.id);
  assert.ok((d.data.get(ATTENTION_KEY) as any).items[id]);
});
test("재시작 중이던 전달은 불명확으로 저장해 중복 전송 근거로 쓰지 않는다", async () => {
  const d = storage(),
    source = s([w({ agents: [a({ state: "blocked" })] })]),
    first = new AttentionRepository(d),
    id = (await first.view(source, 1)).current!.id;
  await first.recordDelivery(id, "sending", source, 2);
  const reopened = new AttentionRepository(d);
  await reopened.view(source, 3);
  assert.equal(
    (d.data.get(ATTENTION_KEY) as any).items[id].deliveryStatus,
    "uncertain",
  );
});
test("저장값 스키마가 깨지면 조용히 무시하지 않는다", async () => {
  const r = new AttentionRepository({
    get: async () => ({ version: 1, focus: null, items: [] }),
    set: async () => {},
  });
  let rejected = false;
  try {
    await r.view(s([]), 1);
  } catch {
    rejected = true;
  }
  assert.equal(rejected, true);
});

test('모든 종류를 여러 바퀴 넘겨도 굶는 항목이 없고 재시작 후 현재 항목이 유지된다',async()=>{
  const d=storage(),r=new AttentionRepository(d),source=s([
    w({id:'approval',agents:[a({state:'blocked'})]}),
    w({id:'question',agents:[a({state:'waiting',tool:q})]}),
    w({id:'checks',pr:{number:1,state:'open',title:'Failed',url:'',checks:'failure'}})
  ])
  let view=await r.view(source,1)
  const order:string[]=[]
  for(let i=0;i<7;i++){
    order.push(view.current!.kind)
    view=await r.change({id:view.current!.id,action:'next'},source,2)
  }
  assert.deepEqual(order,['approval','question','checks','approval','question','checks','approval'])
  const nextId=view.current!.id
  source.workspaces.new=w({id:'new',agents:[a({state:'blocked'})]})
  assert.equal((await new AttentionRepository(d).view(source,3)).current?.id,nextId)
})

test('제외한 신호가 사라진 뒤 같은 질문이 다시 생기면 새 판단으로 다룬다',async()=>{
  const d=storage(),r=new AttentionRepository(d),work=w({agents:[a({state:'waiting',tool:q})]}),source=s([work])
  const old=(await r.view(source,1)).current!
  await r.change({id:old.id,action:'dismiss'},source,2)
  work.agents[0].state='idle'
  await r.view(source,3)
  work.agents[0].state='waiting'
  const fresh=await r.view(source,4)
  assert.ok(fresh.current);assert.notEqual(fresh.current!.id,old.id)
  let rejected=false
  try{await r.change({id:old.id,action:'restore'},source,5)}catch{rejected=true}
  assert.equal(rejected,true)
  const after=await new AttentionRepository(d).view(source,6)
  assert.equal(after.current?.id,fresh.current?.id)
})

test('전달 중에는 sending을 유지하며 빈 응답이나 사라진 세션을 응답 관측으로 표시하지 않는다',async()=>{
  const d=storage(),r=new AttentionRepository(d),work=w({agents:[a({state:'waiting',tool:q})]}),source=s([work])
  const id=(await r.view(source,1)).current!.id
  const sending=await r.recordDelivery(id,'sending',source,2)
  assert.equal(sending.current?.deliveryStatus,'sending')
  await r.recordDelivery(id,'accepted',source,3)
  work.agents=[]
  const gone=await r.view(source,4)
  assert.equal(gone.recent.find(i=>i.id===id)?.deliveryStatus,'accepted')
  work.agents=[a({state:'idle',lastMessage:'새 응답'})]
  const response=await r.view(source,5)
  assert.equal(response.recent.find(i=>i.id===id)?.deliveryStatus,'response-observed')
})

test('저장 경계가 넘쳐도 현재 읽던 항목은 유지하고 일부 목록임을 표시한다',async()=>{
  const d=storage(),r=new AttentionRepository(d),source=s([w({id:'old',agents:[a({state:'blocked'})]})])
  const first=(await r.view(source,1)).current!
  for(let i=0;i<210;i++)source.workspaces['w'+i]=w({id:'w'+i,agents:[a({state:'blocked'})]})
  const view=await r.view(source,2)
  assert.equal(view.current?.id,first.id);assert.equal(view.coverage,'bounded')
  assert.equal(Object.keys((d.data.get(ATTENTION_KEY) as any).items).length,200)
})
