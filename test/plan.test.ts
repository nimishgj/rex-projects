import { test } from "node:test";
import assert from "node:assert/strict";
import { keptIn, planSync, skippedTabs, tabLabel, type Step } from "../src/plan.ts";
import type { Snapshot, Tab } from "../src/live.ts";
import type { Project } from "../src/config.ts";
import type { Conversation } from "../src/conversations.ts";

const A: Project = { name: "a", folder: "/h/a", agent: "claude" };
const B: Project = { name: "b", folder: "/h/b", agent: "claude" };
const conv = (id: string, folder = "/h/a"): Conversation => ({ key: `claude:${id}`, agent: "claude", id, title: `T${id}`, folder, file: "", modified: 1 });
const run = (id: string, folder = "/h/a", title: string | undefined = `T${id}`) => ({ key: `claude:${id}`, agent: "claude" as const, folder, title });
let n = 0;
const tab = (session: string, label: string, o: Partial<Tab> & { rp?: string; pinned?: boolean; exited?: boolean; panes?: number } = {}): Tab => ({
  sessionId: "s:" + session, sessionLabel: session, windowId: "w" + ++n, label, running: o.running ?? [],
  blocks: Array.from({ length: o.panes ?? 1 }, (_, i) => ({ id: `b${n}.${i}`, label: i === 0 && o.rp ? `rp:claude:${o.rp}${o.pinned ? "#pinned" : ""}` : "shell", exited: i === 0 && !!o.exited })),
});
const snap = (...tabs: Tab[]): Snapshot => ({ tabs, sessions: [...new Set(tabs.map((t) => t.sessionLabel))].map((l) => ({ id: "s:" + l, label: l })) });
const plan = (s: Snapshot, recent: Conversation[] = [], projects = [A, B]) => {
  const m = new Map<string, Conversation[]>();
  for (const c of recent) m.set(c.folder, [...(m.get(c.folder) ?? []), c]);
  return planSync(s, m, projects, "/h");
};
const kinds = (steps: Step[]) => steps.map((s) => s.do);

test("an empty Rex gets a session and one tab per conversation", () => {
  const steps = plan(snap(), [conv("1"), conv("2")]);
  assert.deepEqual(kinds(steps), ["session", "create", "create"]);
});
test("a finished layout needs nothing", () => {
  const s = snap(tab("a", "○ T1", { rp: "1" }), tab("a", "● T2", { rp: "2", running: [run("2")] }), tab("a", "● disk full", { running: [run("3")] }));
  assert.deepEqual(plan(s, [conv("1"), conv("2"), conv("3")]), []);
});
test("a running agent moves to its project and the session it leaves is removed", () => {
  const steps = plan(snap(tab("task", "disk full", { running: [run("1")] })), [conv("1")]);
  assert.deepEqual(kinds(steps), ["session", "move", "label", "removeIfEmpty"]);
  assert.equal((steps[1] as any).project, "a");
  assert.equal((steps[2] as any).label, "● disk full");
});
test("a session that keeps another tab is not removed", () => {
  const steps = plan(snap(tab("task", "x", { running: [run("1")] }), tab("task", "shell")));
  assert.ok(!kinds(steps).includes("removeIfEmpty"));
});
test("fleet, plain shells and agents in temporary folders are left alone", () => {
  assert.deepEqual(plan(snap(tab("fleet", "m", { running: [run("1")] }), tab("x", "shell"), tab("y", "z", { running: [run("2", "/private/tmp/q")] }))), []);
});
test("a conversation running in fleet gets no second tab", () => {
  assert.deepEqual(plan(snap(tab("fleet", "m", { running: [run("1")] })), [conv("1")]), []);
});
test("a tab with agents from two projects follows the first", () => {
  const steps = plan(snap(tab("task", "x", { running: [run("1", "/h/b"), run("2", "/h/a")], panes: 2 })));
  assert.deepEqual(steps.filter((s) => s.do === "move").map((s: any) => s.project), ["b"]);
});
test("a conversation running in two tabs moves both and creates none", () => {
  const steps = plan(snap(tab("t1", "x", { running: [run("1")] }), tab("t2", "y", { running: [run("1")] })), [conv("1")]);
  assert.equal(steps.filter((s) => s.do === "move").length, 2);
  assert.ok(!kinds(steps).includes("create") && !kinds(steps).includes("close"));
});
test("an unloaded tab is closed when its conversation runs elsewhere", () => {
  const idle = tab("a", "○ T1", { rp: "1" });
  const steps = plan(snap(idle, tab("a", "● x", { running: [run("1")] })), [conv("1")]);
  assert.deepEqual(steps, [{ do: "close", tab: idle }]);
});
test("an unnamed tab is named after its conversation", () => {
  const steps = plan(snap(tab("a", "Window c3f132ec", { running: [run("1")] })));
  assert.equal((steps[0] as any).label, "● T1");
});
test("a named tab gets its name back when nothing runs in it", () => {
  const steps = plan(snap(tab("a", "● disk full")));
  assert.equal((steps[0] as any).label, "disk full");
});
test("an unloaded tab outside the limits, duplicated or dead is closed", () => {
  assert.deepEqual(kinds(plan(snap(tab("a", "○ T9", { rp: "9" }), tab("a", "x")))), ["close"]);
  assert.deepEqual(kinds(plan(snap(tab("a", "○ T1", { rp: "1" }), tab("a", "○ T1", { rp: "1" })), [conv("1")])), ["close"]);
  assert.deepEqual(kinds(plan(snap(tab("a", "○ T1", { rp: "1", exited: true })), [conv("1")])), ["create", "close"]);
});
test("a tab with more than one pane is never closed", () => {
  assert.ok(!kinds(plan(snap(tab("a", "○ T9", { rp: "9", panes: 2 })))).includes("close"));
});
test("an unloaded tab with a stale dot or title is relabelled", () => {
  assert.deepEqual(plan(snap(tab("a", "● old", { rp: "1" })), [conv("1")]).map((s: any) => s.label), ["○ T1"]);
});
test("a renamed project session is found by its tabs and gets its name back", () => {
  const steps = plan(snap(tab("renamed", "○ T1", { rp: "1" })), [conv("1"), conv("2")]);
  assert.deepEqual(steps[0], { do: "name", sessionId: "s:renamed", from: "renamed", project: "a" });
  assert.deepEqual(kinds(steps), ["name", "create"]);
  assert.equal((steps[1] as any).sessionId, "s:renamed");
});
test("tab labels stay within Rex's 128 characters", () => {
  assert.equal(tabLabel(false, "x"), "○ x");
  assert.equal([...tabLabel(true, "é".repeat(300))].length, 128);
});
test("agents in temporary folders are reported as skipped", () => {
  const t = tab("y", "z", { running: [run("2", "/private/tmp/q")] });
  assert.deepEqual(skippedTabs(snap(t, tab("a", "x", { running: [run("1")] }), tab("fleet", "m", { running: [run("3", "/tmp")] }))), [t]);
});
test("an agent started in another folder stays in the project it was started from", () => {
  const t = tab("a", "● T1", { rp: "1", pinned: true, running: [run("1", "/h/b")] });
  assert.deepEqual(plan(snap(t)), []);
  assert.deepEqual([...keptIn(snap(t), [A, B])], [["claude:1", A]]);
});
test("a label cut at a space matches what Rex stores", () => {
  assert.doesNotMatch(tabLabel(true, "x".repeat(120) + " yy"), / $/);
});
test("labels from before titles were short are replaced", () => {
  const steps = plan(snap(tab("a", "● pi · check the curr", { running: [run("1")] }), tab("a", "● claude · x", { running: [run("2")] })));
  assert.deepEqual(steps.map((s: any) => s.label), ["● T1", "● T2"]);
});
