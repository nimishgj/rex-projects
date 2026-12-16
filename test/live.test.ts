import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeRex } from "./fake.ts";
import { snapshot } from "../src/live.ts";

const proc = (argv0: string, pid: number, cwd = "/h/a", more = {}) => ({ last_exit: null, foreground: { pid, argv0, path: "/bin/" + argv0, name: argv0, cwd }, ancestors: [], ...more });
const win = (id: string, label: string, blocks: [string, string][]) => ({ window_id: id, label, layers: [{ blocks: blocks.map(([b, l]) => ({ block_id: b, label: l, flavor: "com.superlogical.terminal.shell" })) }] });
function home() {
  const h = mkdtempSync(join(tmpdir(), "rp-home-"));
  mkdirSync(join(h, ".claude/sessions"), { recursive: true });
  mkdirSync(join(h, ".pi/coms/projects/default/agents"), { recursive: true });
  writeFileSync(join(h, ".claude/sessions/10.json"), JSON.stringify({ pid: 10, sessionId: "c-1", name: "Named" }));
  writeFileSync(join(h, ".pi/coms/projects/default/agents/x.json"), JSON.stringify({ pid: 20, sessionFile: "/s/2026-12-16T12-05-06-577Z_p-1.jsonl", task: "do it" }));
  return h;
}

test("running agents are identified in every pane", () => {
  fakeRex([["ls --json", { sessions: [{ session_id: "s1", label: "L" }] }],
    ["session inspect s1", { windows: [win("w1", "one", [["b1", "shell"], ["b2", "shell"], ["b3", "shell"]]), win("w2", "two", [["b4", "shell"], ["b5", "shell"]])] }],
    ["-b b1", proc("claude", 10)], ["-b b2", proc("pi", 20, "/h/p")], ["-b b3", proc("-zsh", 30)],
    ["-b b4", proc("claude", 11)], ["-b b5", proc("vim", 40, "/h/a", { ancestors: [{ pid: 10, argv0: "claude", path: "/x/claude", cwd: "/h/a" }] })]]);
  const s = snapshot(home());
  assert.deepEqual(s.sessions, [{ id: "s1", label: "L" }]);
  assert.deepEqual(s.tabs[0].running, [{ key: "claude:c-1", agent: "claude", folder: "/h/a", title: "Named" }, { key: "pi:p-1", agent: "pi", folder: "/h/p", title: "do it" }]);
  assert.deepEqual(s.tabs[1].running.map((r) => r.key), ["claude:unknown:b4", "claude:c-1"]);
});
test("our own tab is idle at its prompt and running while anything else is in front", () => {
  fakeRex([["ls --json", { sessions: [{ session_id: "s1", label: "L" }] }],
    ["session inspect s1", { windows: [win("w1", "○ x", [["b1", "rp:claude:z"]]), win("w2", "● x", [["b2", "rp:pi:y"]]), win("w3", "x", [["b3", "rp:pi:q"]])] }],
    ["-b b1", proc("/bin/sh", 30)], ["-b b2", proc("node", 31)], ["-b b3", { last_exit: { code: 0 }, foreground: null }]]);
  const s = snapshot(home());
  assert.deepEqual(s.tabs.map((t) => t.running.map((r) => r.key)), [[], ["pi:y"], []]);
  assert.deepEqual(s.tabs.map((t) => t.blocks[0].exited), [false, false, true]);
});
test("a pane that can't be read is kept without an agent", () => {
  fakeRex([["ls --json", { sessions: [{ session_id: "s1", label: "L" }] }], ["session inspect s1", { windows: [win("w1", "t", [["b1", "tunnel"]])] }], ["-b b1", { fail: "no method" }]]);
  assert.equal(snapshot(home()).tabs[0].blocks.length, 1);
});
test("a name Claude derived from the folder is not a title", () => {
  const h = home();
  writeFileSync(join(h, ".claude/sessions/12.json"), JSON.stringify({ pid: 12, sessionId: "c-2", name: "capo-8a", nameSource: "derived" }));
  fakeRex([["ls --json", { sessions: [{ session_id: "s1", label: "L" }] }], ["session inspect s1", { windows: [win("w1", "t", [["b1", "shell"]])] }], ["-b b1", proc("claude", 12)]]);
  assert.equal(snapshot(h).tabs[0].running[0].title, undefined);
});
test("our prompt is idle when Rex reports macOS login in front", () => {
  fakeRex([["ls --json", { sessions: [{ session_id: "s1", label: "L" }] }], ["session inspect s1", { windows: [win("w1", "○ x", [["b1", "rp:pi:y"]])] }],
    ["-b b1", { last_exit: null, foreground: { pid: 5, name: "login", path: "/usr/bin/login" } }]]);
  assert.deepEqual(snapshot(home()).tabs[0].running, []);
});
test("our tab that a Rex restart turned into a plain shell counts as ended", () => {
  const shell = { last_exit: null, foreground: { pid: 5, argv0: "-zsh", name: "zsh", cwd: "/h/a" }, ancestors: [{ pid: 4, name: "login" }] };
  fakeRex([["ls --json", { sessions: [{ session_id: "s1", label: "L" }] }], ["session inspect s1", { windows: [win("w1", "○ x", [["b1", "rp:pi:y"]]), win("w2", "mine", [["b2", "shell"]])] }], ["-b b", shell]]);
  const s = snapshot(home());
  assert.deepEqual(s.tabs.map((t) => [t.running.length, t.blocks[0].exited]), [[0, true], [0, false]]);
});
