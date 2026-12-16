import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeRex } from "./fake.ts";
import { apply, createTab } from "../src/apply.ts";
import type { Tab } from "../src/live.ts";
import type { Conversation } from "../src/conversations.ts";

const tab = (w: string): Tab => ({ sessionId: "s0", sessionLabel: "task", windowId: w, label: w, blocks: [{ id: "b" + w, label: "rp:claude:1", exited: false }], running: [] });
const c: Conversation = { key: "claude:1", agent: "claude", id: "1", title: "T", folder: "/h/a", file: "", modified: 1 };
const args = (call: string[]) => JSON.parse(call.at(-1)!);

test("steps go to the session made for the project", () => {
  const f = fakeRex([["session.create", { session_id: "new" }]]);
  assert.deepEqual(apply([{ do: "session", project: "a" }, { do: "move", tab: tab("w1"), project: "a" }, { do: "create", project: "a", conversation: c }]).failed, []);
  const move = f.calls().find((x) => x.includes("session.transfer_window"))!;
  assert.deepEqual(args(move), { session_id: "s0", window_id: "w1", to_session_id: "new" });
  const made = args(f.calls().find((x) => x.includes("session.new_window"))!);
  assert.equal(made.session_id, "new");
  assert.equal(made.window_label, "○ T");
  assert.equal(made.layout.block.label, "rp:claude:1");
  assert.equal(made.focus, false);
});
test("a tab is relabelled in the session it was moved to", () => {
  const f = fakeRex([]);
  const t = tab("w1");
  apply([{ do: "move", tab: t, project: "a", sessionId: "s9" }, { do: "label", tab: t, label: "● x" }]);
  assert.equal(args(f.calls().find((x) => x.includes("session.set_window_label"))!).session_id, "s9");
});
test("one failure is reported and the rest still run", () => {
  const f = fakeRex([["w1", { fail: "gone" }]]);
  const r = apply([{ do: "label", tab: tab("w1"), label: "x" }, { do: "label", tab: tab("w2"), label: "y" }]);
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0], /w1.*gone/);
  assert.equal(f.calls().length, 2);
});
const one = (b: string[]) => ({ windows: [{ window_id: "w1", layers: [{ blocks: b.map((block_id) => ({ block_id })) }] }] });
const prompt = { last_exit: null, foreground: { pid: 1, name: "login" } };
const closed = (answers: [string, unknown][]) => {
  const f = fakeRex(answers);
  apply([{ do: "close", tab: tab("w1") }]);
  return f.calls().some((x) => x.includes("session.close_window"));
};
test("an idle tab is closed", () => assert.ok(closed([["session inspect", one(["bw1"])], ["process", prompt]])));
test("a tab that started running since the plan is not closed", () =>
  assert.ok(!closed([["session inspect", one(["bw1"])], ["process", { last_exit: null, foreground: { pid: 1, argv0: "claude" } }]])));
test("a tab that was split since the plan is not closed", () => assert.ok(!closed([["session inspect", one(["bw1", "new"])], ["process", prompt]])));
test("a session is removed only when it has no tabs and no detached programs", () => {
  const killed = (windows: unknown[], blocks: unknown[]) => {
    const f = fakeRex([["session inspect", { windows }], ["session.list_blocks", { blocks }]]);
    apply([{ do: "removeIfEmpty", sessionId: "s0", label: "task" }]);
    return f.calls().some((x) => x.join(" ") === "session kill s0");
  };
  assert.ok(killed([], []));
  assert.ok(!killed([{}], []));
  assert.ok(!killed([], [{ block_id: "detached" }]));
});
test("a tab opened to start at once takes focus", () => {
  const f = fakeRex([["session.new_window", { window_id: "w" }]]);
  assert.deepEqual(createTab("s", c, true), { session_id: "s", window_id: "w" });
  const a = args(f.calls()[0]);
  assert.equal(a.focus, true);
  assert.ok(a.layout.block.options.command.includes("--start"));
  assert.deepEqual(a.layout.block.options.command.slice(-3), ["claude:1", "T", "/h/a"]);
});
test("a session Rex already removed is not a failure", () => {
  fakeRex([["session inspect", { fail: 'session target "s0" not found' }]]);
  assert.deepEqual(apply([{ do: "removeIfEmpty", sessionId: "s0", label: "task" }]).failed, []);
});
test("a tab left as a plain shell by a Rex restart is closed", () =>
  assert.ok(closed([["session inspect", one(["bw1"])], ["process", { last_exit: null, foreground: { pid: 1, argv0: "-zsh", name: "zsh" } }]])));
test("a project's session gets its name back", () => {
  const f = fakeRex([]);
  assert.deepEqual(apply([{ do: "name", sessionId: "s5", from: "x", project: "a" }]).failed, []);
  assert.deepEqual(args(f.calls()[0]), { session_id: "s5", label: "a" });
});
