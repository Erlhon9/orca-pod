import type { Snapshot, WorkspaceView } from "./model";
import { readQuestions } from "./questions";
import { createHash } from "node:crypto";
import { decisionProposal, decisionCurrent, validDecision, type DecisionProposal } from './decision-proposal';

export const ATTENTION_KEY = "pod.attention.v1";
export type AttentionKind = "approval" | "question" | "checks" | "decision";
export type DeliveryStatus =
  "sending" | "accepted" | "uncertain" | "response-observed";
export type AttentionState = "active" | "snoozed" | "dismissed" | "resolved";
export interface AttentionItem {
  id: string;
  workspaceId: string;
  sessionKey: string | null;
  kind: AttentionKind;
  title: string;
  evidence: string;
  firstSeen: number;
  lastSeen: number;
  state: AttentionState;
  resolvedAt: number;
  snoozedUntil: number;
  deliveryStatus: DeliveryStatus | null;
  deliveryAt: number;
  decision?: DecisionProposal;
  signedOption?: number;
}
interface Stored extends AttentionItem {
  signalId: string;
  generation: number;
  movedAt: number;
  deliveryMessage: string;
}
interface Root {
  version: 1;
  focus: string | null;
  items: Record<string, Stored>;
  truncated: boolean;
}
export interface AttentionView {
  current: AttentionItem | null;
  items: AttentionItem[];
  snoozed: number;
  recent: AttentionItem[];
  coverage: "complete" | "bounded";
}
export interface AttentionStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<unknown>;
}
const empty = (): Root => ({
  version: 1,
  focus: null,
  items: {},
  truncated: false,
});
const h = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const cap = (v: unknown, n: number) =>
  typeof v === "string" ? v.slice(0, n) : "";
const at = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
const rank: Record<AttentionKind, number> = {
  approval: 0,
  question: 1,
  decision: 1,
  checks: 2,
};
type Signal=Pick<AttentionItem,'id'|'workspaceId'|'sessionKey'|'kind'|'title'|'evidence'|'decision'>;
function signals(s: Snapshot, root:Root) {
  const out: Signal[] = Object.values(root.items).filter(item=>item.kind==='decision'&&!item.resolvedAt&&decisionCurrent(item,s)).map(item=>({id:item.signalId,workspaceId:item.workspaceId,sessionKey:item.sessionKey,kind:item.kind,title:item.title,evidence:item.evidence,decision:item.decision!}));
  for (const w of Object.values(s.workspaces)) {
    if (w.status === "completed") continue;
    for (const a of w.agents) {
      if (a.state === "blocked") out.push(make(w, "approval", a));
      if (
        a.state === "waiting" &&
        a.tool?.name === "AskUserQuestion" &&
        readQuestions(a.tool.input).length
      )
        out.push(make(w, "question", a));
    }
    if (
      w.pr?.state === "open" &&
      w.pr.checks === "failure" &&
      !w.agents.some((a) => a.state === "working")
    )
      out.push(make(w, "checks"));
  }
  return out;
}
function make(
  w: WorkspaceView,
  kind: AttentionKind,
  a?: WorkspaceView["agents"][number],
) {
  const signal =
    kind === "checks"
      ? [w.id, "checks", w.pr?.number, w.pr?.checks, w.pr?.title]
      : kind === "approval"
        ? [w.id, a?.key, "blocked", a?.since, a?.tool]
        : [w.id, a?.key, "question", a?.since, readQuestions(a?.tool?.input)];
  const id = `${kind}:${h(signal)}`;
  const evidence =
    kind === "checks"
      ? `PR #${w.pr!.number} 검사 실패`
      : kind === "approval"
        ? `${a?.title || "세션"}에서 확인을 기다립니다`
        : readQuestions(a?.tool?.input)[0]?.question ||
          "세션에서 답변을 기다립니다";
  return {
    id,
    workspaceId: w.id,
    sessionKey: a?.key ?? null,
    kind,
    title:
      kind === "approval"
        ? "확인이 필요한 요청"
        : kind === "question"
          ? "답변이 필요한 질문"
          : "PR 검사 실패",
    evidence: cap(evidence, 1600),
  };
}
function load(raw: unknown): Root {
  if (raw == null) return empty();
  const r = raw as any;
  if (
    !r ||
    typeof r !== "object" ||
    Array.isArray(r) ||
    r.version !== 1 ||
    !r.items || typeof r.items !== "object" ||
    Array.isArray(r.items) ||
    !(r.focus === null || typeof r.focus === "string") ||
    !(r.truncated === undefined || typeof r.truncated === "boolean")
  )
    throw new Error("판단 대기 목록을 읽지 못했습니다");
  const out = empty();
  out.focus = r.focus;
  out.truncated = r.truncated === true;
  for (const [id, v] of Object.entries(r.items).slice(-200) as [
    string,
    any,
  ][]) {
    if (
      !v ||
      v.id !== id ||
      !(v.signalId === undefined || typeof v.signalId === "string") ||
      !(v.generation === undefined || Number.isSafeInteger(v.generation) && v.generation >= 0) ||
      typeof v.workspaceId !== "string" ||
      !(v.sessionKey === null || typeof v.sessionKey === "string") ||
      !["approval", "question", "checks", "decision"].includes(v.kind) ||
      (v.kind==='decision'&&!validDecision(v.decision)) ||
      (v.signedOption!==undefined&&(!Number.isInteger(v.signedOption)||!v.decision?.options?.[v.signedOption])) ||
      typeof v.title !== "string" ||
      typeof v.evidence !== "string" ||
      !["active", "snoozed", "dismissed", "resolved"].includes(v.state) ||
      !(
        v.deliveryStatus === null ||
        ["sending", "accepted", "uncertain", "response-observed"].includes(
          v.deliveryStatus,
        )
      ) ||
      typeof v.deliveryMessage !== "string" ||
      !Number.isFinite(v.firstSeen) ||
      !Number.isFinite(v.lastSeen) ||
      !Number.isFinite(v.resolvedAt) ||
      !Number.isFinite(v.snoozedUntil) ||
      !Number.isFinite(v.deliveryAt) ||
      !Number.isFinite(v.movedAt)
    )
      throw new Error("판단 대기 목록을 읽지 못했습니다");
    out.items[id] = {
      ...v,
      signalId: v.signalId ?? id,
      generation: v.generation ?? 0,
      deliveryMessage: cap(v.deliveryMessage, 100),
      workspaceId: cap(v.workspaceId, 2000),
      sessionKey: v.sessionKey === null ? null : cap(v.sessionKey, 2000),
      title: cap(v.title, 400),
      evidence: cap(v.evidence, 1600),
      firstSeen: at(v.firstSeen),
      lastSeen: at(v.lastSeen),
      resolvedAt: at(v.resolvedAt),
      snoozedUntil: at(v.snoozedUntil),
      deliveryAt: at(v.deliveryAt),
      movedAt: at(v.movedAt),
    };
  }
  return out;
}
function message(s: Snapshot, item: Stored) {
  const a = item.sessionKey
      ? s.workspaces[item.workspaceId]?.agents.find(
          (x) => x.key === item.sessionKey,
        )
      : undefined,
    text = a?.lastMessage.trim();
  return text ? h(text) : "";
}
function observed(snap: Snapshot, item: Stored) {
  const current = message(snap, item);
  return (
    (item.deliveryStatus === "accepted" ||
      item.deliveryStatus === "uncertain") &&
    !!current &&
    current !== item.deliveryMessage
  );
}
function rebuild(root: Root, snap: Snapshot, now: number) {
  const next = structuredClone(root),
    seen = new Set<string>();
  const latest = new Map<string, Stored>();
  for (const item of Object.values(next.items)) {
    const prior = latest.get(item.signalId);
    if (!prior || prior.generation < item.generation) latest.set(item.signalId, item);
  }
  for (const signal of signals(snap, root)) {
    const old = latest.get(signal.id);
    const resumed = old && (old.resolvedAt > 0 || old.state === "resolved");
    const generation = old ? old.generation + (resumed ? 1 : 0) : 0;
    const id = generation ? signal.id + ':' + generation : signal.id;
    seen.add(id);
    next.items[id] = old && !resumed
      ? {
          ...old, ...signal, id,
          deliveryStatus: observed(snap, old) ? "response-observed" : old.deliveryStatus,
        }
      : {
          ...signal, id, signalId: signal.id, generation,
          firstSeen: now, lastSeen: now, state: "active", resolvedAt: 0,
          snoozedUntil: 0, deliveryStatus: null, deliveryAt: 0,
          movedAt: 0, deliveryMessage: "",
        };
  }
  for (const item of Object.values(next.items)) {
    if (!seen.has(item.id) && !item.resolvedAt) {
      if (item.state !== "dismissed") item.state = "resolved";
      item.resolvedAt = now;
    }
    if (observed(snap, item)) item.deliveryStatus = "response-observed";
  }
  const keep = Object.values(next.items)
    .sort(
      (a, b) =>
        (a.id === root.focus ? -1 : 0) - (b.id === root.focus ? -1 : 0) ||
        (a.state === "active" || a.state === "snoozed" ? 0 : 1) -
          (b.state === "active" || b.state === "snoozed" ? 0 : 1) ||
        b.firstSeen - a.firstSeen,
    )
    .slice(0, 200);
  next.truncated =
    next.truncated || Object.keys(next.items).length > keep.length;
  next.items = Object.fromEntries(keep.map((item) => [item.id, item]));
  if (next.focus && !next.items[next.focus]) next.focus = null;
  return next;
}
function render(
  root: Root,
  snap: Snapshot,
  now: number,
): [AttentionView, Root] {
  const next = rebuild(root, snap, now);
  for (const x of Object.values(next.items))
    if (x.state === "snoozed" && x.snoozedUntil <= now) x.state = "active";
  const active = Object.values(next.items)
    .filter((x) => x.state === "active" && x.deliveryStatus !== "accepted")
    .sort(
      (a, b) =>
        (a.movedAt > 0 ? 1 : 0) - (b.movedAt > 0 ? 1 : 0) ||
        (a.movedAt && b.movedAt ? a.movedAt - b.movedAt : rank[a.kind] - rank[b.kind]) ||
        a.firstSeen - b.firstSeen ||
        a.id.localeCompare(b.id),
    );
  const current =
    (next.focus && active.find((x) => x.id === next.focus)) ||
    active[0] ||
    null;
  next.focus = current?.id ?? null;
  const recent = Object.values(next.items)
    .filter(
      (x) =>
        x.state === "dismissed" ||
        x.state === "snoozed" ||
        x.state === "resolved" ||
        x.deliveryStatus === "accepted",
    )
    .sort(
      (a, b) =>
        Math.max(b.resolvedAt, b.deliveryAt) -
        Math.max(a.resolvedAt, a.deliveryAt),
    )
    .slice(0, 30);
  return [
    {
      current: current && strip(current),
      items: active.map(strip),
      snoozed: Object.values(next.items).filter((x) => x.state === "snoozed")
        .length,
      recent: recent.map(strip),
      coverage: next.truncated ? "bounded" : "complete",
    },
    next,
  ];
}
function strip(x: Stored): AttentionItem {
  const { signalId, generation, movedAt, deliveryMessage, ...rest } = x;
  return structuredClone(rest);
}
export function attentionChange(input: unknown) {
  const x = input as any;
  if (
    !x ||
    typeof x !== "object" ||
    Array.isArray(x) ||
    Object.keys(x).some((k) => !["id", "action", "minutes"].includes(k)) ||
    typeof x.id !== "string" ||
    !x.id ||
    x.id.length > 300 ||
    !["next", "snooze", "dismiss", "restore"].includes(x.action) ||
    !(
      x.minutes === undefined ||
      (Number.isInteger(x.minutes) && x.minutes >= 1 && x.minutes <= 10080)
    ) ||
    (x.action === "snooze" && x.minutes === undefined)
  )
    throw new Error("판단 대기 목록 변경을 확인하세요");
  return {
    id: x.id,
    action: x.action as "next" | "snooze" | "dismiss" | "restore",
    minutes: x.minutes ?? 0,
  };
}
export class AttentionRepository {
  private root: Root | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private needsPersist = false;
  constructor(private storage: AttentionStorage) {}
  async propose(input:unknown,s:Snapshot,now=Date.now()) {
    const proposal=decisionProposal(input,s),run=this.queue.catch(()=>{}).then(async()=>{
      const before=structuredClone(await this.get()),[,next]=render(before,s,now);
      const id='decision:'+h([proposal.workspaceId,proposal.sessionKey,proposal.decision.sourceVersion]);
      const existing=next.items[id];
      if(existing){
        if(JSON.stringify(existing.decision)!==JSON.stringify(proposal.decision))throw new Error('이 원문에는 이미 결재안이 있습니다. 기존 카드를 확인하세요');
        return render(next,s,now)[0];
      }
      next.items[id]={id,signalId:id,generation:0,...proposal,kind:'decision',title:proposal.decision.title,evidence:proposal.decision.evidence,
        firstSeen:now,lastSeen:now,state:'active',resolvedAt:0,snoozedUntil:0,deliveryStatus:null,deliveryAt:0,movedAt:0,deliveryMessage:''};
      const [result,rebuilt]=render(next,s,now);
      try{await this.storage.set(ATTENTION_KEY,rebuilt)}catch(e){this.root=before;throw e}
      this.root=rebuilt;this.needsPersist=false;return result;
    });
    this.queue=run;return run;
  }
  private async get() {
    if (this.root) return this.root;
    const root = load(await this.storage.get(ATTENTION_KEY));
    for (const item of Object.values(root.items)) {
      if (item.deliveryStatus === "sending") {
        item.deliveryStatus = "uncertain";
        this.needsPersist = true;
      }
    }
    this.root = root;
    return root;
  }
  view(s: Snapshot, now = Date.now()) {
    const run = this.queue
      .catch(() => {})
      .then(async () => {
        const before = structuredClone(await this.get()),
          [result, next] = render(before, s, now);
        try {
          if (
            this.needsPersist ||
            JSON.stringify(before) !== JSON.stringify(next)
          )
            await this.storage.set(ATTENTION_KEY, next);
        } catch (e) {
          this.root = before;
          throw e;
        }
        this.root = next;
        this.needsPersist = false;
        return result;
      });
    this.queue = run;
    return run;
  }
  change(input: unknown, s: Snapshot, now = Date.now()) {
    const c = attentionChange(input),
      run = this.queue
        .catch(() => {})
        .then(async () => {
          const before = structuredClone(await this.get()),
            [, next] = render(before, s, now),
            item = next.items[c.id];
          if (!item || item.resolvedAt || item.state === "resolved") throw new Error("현재 판단 항목을 찾지 못했습니다");
          if (c.action === "next") {
            if (next.focus !== c.id)
              throw new Error("현재 판단 항목만 넘길 수 있습니다");
            item.movedAt = Math.max(now, ...Object.values(next.items).map(x => x.movedAt)) + 1;
            next.focus = null;
          } else if (c.action === "snooze") {
            item.state = "snoozed";
            item.snoozedUntil = now + c.minutes * 60000;
            next.focus = null;
          } else if (c.action === "dismiss") {
            item.state = "dismissed";
            next.focus = null;
          } else {
            if (item.state !== "dismissed" && item.state !== "snoozed") throw new Error("복원할 보류 또는 제외 항목이 아닙니다");
            item.state = "active";
            item.snoozedUntil = 0;
            item.movedAt = 0;
          }
          const [result, rebuilt] = render(next, s, now);
          try { await this.storage.set(ATTENTION_KEY, rebuilt); }
          catch (e) { this.root = before; throw e; }
          this.root = rebuilt;
          this.needsPersist = false;
          return result;
        });
    this.queue = run;
    return run;
  }
  recordDelivery(
    id: string,
    status: DeliveryStatus,
    s: Snapshot,
    now = Date.now(),
    signedOption?: number,
  ) {
    const run = this.queue
      .catch(() => {})
      .then(async () => {
        const before = structuredClone(await this.get()),
          [, next] = render(before, s, now),
          item = next.items[id];
        if (!item) throw new Error("판단 항목을 찾지 못했습니다");
        if(status==='sending'&&(item.state!=='active'||item.resolvedAt||item.deliveryStatus))throw new Error('이 항목의 전달 결과를 먼저 확인하세요');
        if(signedOption!==undefined){
          if(status!=='sending'||!Number.isInteger(signedOption)||!item.decision?.options[signedOption])throw new Error('전달할 결재 선택지를 확인하세요');
          item.signedOption=signedOption;
        }
        item.deliveryStatus = status;
        item.deliveryAt = now;
        if (status === "sending") item.deliveryMessage = message(s, item);
        if (status === "accepted" && next.focus === id) next.focus = null;
        const [result, rebuilt] = render(next, s, now);
        try { await this.storage.set(ATTENTION_KEY, rebuilt); }
        catch (e) { this.root = before; throw e; }
        this.root = rebuilt;
        this.needsPersist = false;
        return result;
      });
    this.queue = run;
    return run;
  }
}
