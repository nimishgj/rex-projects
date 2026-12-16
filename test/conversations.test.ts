import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { cleanTitle, pickRecent, readConversations, type Conversation } from "../src/conversations.ts";

function store() {
  const root = mkdtempSync(join(tmpdir(), "rp-"));
  const claudeDir = join(root, "claude"), piDir = join(root, "pi");
  const put = (dir: string, name: string, lines: (object | string)[], when?: number) => {
    mkdirSync(join(dir, "proj"), { recursive: true });
    const f = join(dir, "proj", name + ".jsonl");
    writeFileSync(f, lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n");
    if (when) utimesSync(f, when / 1000, when / 1000);
  };
  return {
    claude: (n: string, l: (object | string)[], w?: number) => put(claudeDir, n, l, w),
    pi: (n: string, l: (object | string)[], w?: number) => put(piDir, n, l, w),
    read: (since?: number) => readConversations({ claudeDir, piDir, since }),
  };
}
const user = (content: unknown, extra = {}) => ({ type: "user", cwd: "/h/a", entrypoint: "cli", message: { role: "user", content }, ...extra });
const piHead = { type: "session", id: "p1", cwd: "/h/p" };

test("a Claude conversation is read with its own title", () => {
  const s = store();
  s.claude("c1", [user("hello there"), { type: "ai-title", aiTitle: "Old" }, { type: "ai-title", aiTitle: "Fix drift" }]);
  const [c] = s.read();
  assert.deepEqual([c.key, c.agent, c.id, c.title, c.folder], ["claude:c1", "claude", "c1", "Fix drift", "/h/a"]);
});
test("without a title the first real message is used, on one line, cut to 60", () => {
  const s = store();
  s.claude("c1", [user("secret caveat", { isMeta: true }), user("<command-name>/clear</command-name>"),
    user([{ type: "tool_result", content: "x" }]), user("first\n  line " + "y".repeat(80))]);
  const t = s.read()[0].title;
  assert.ok(t.startsWith("first line yyy"));
  assert.equal(t.length, 60);
});
test("a compaction notice is not used as a title", () => {
  const s = store();
  s.claude("c", [user("The conversation history before this point was compacted into the following summary: x"), user("real")]);
  assert.equal(s.read()[0].title, "real");
});
test("program-started and empty Claude files are left out", () => {
  const s = store();
  s.claude("a", [user("hi", { entrypoint: "sdk-ts" })]);
  s.claude("b", [{ type: "mode", cwd: "/h/a" }]);
  assert.deepEqual(s.read(), []);
});
test("a pi conversation copied into Claude's store is left out, unless continued in Claude", () => {
  const s = store();
  s.claude("copy", [user("hi"), user("more", { entrypoint: "sdk-ts" })]);
  s.claude("continued", [user("hi"), user("more", { entrypoint: "sdk-ts" }), user("mine")]);
  assert.deepEqual(s.read().map((c) => c.id), ["continued"]);
});
test("pi uses its session name, else the first message as text or parts", () => {
  const s = store();
  s.pi("1", [piHead, { type: "message", message: { role: "user", content: "hi" } }, { type: "session_info", name: "Named" }]);
  s.pi("2", [{ ...piHead, id: "p2" }, { type: "message", message: { role: "user", content: "plain" } }]);
  s.pi("3", [{ ...piHead, id: "p3" }, { type: "message", message: { role: "user", content: [{ type: "text", text: "parts" }] } }]);
  assert.deepEqual(Object.fromEntries(s.read().map((c) => [c.key, c.title])), { "pi:p1": "Named", "pi:p2": "plain", "pi:p3": "parts" });
});
test("broken lines and very large files are handled", () => {
  const s = store();
  const filler = Array.from({ length: 700 }, () => ({ type: "assistant", pad: "z".repeat(1000) }));
  s.claude("big", ["{broken", user("start"), ...filler, { type: "ai-title", aiTitle: "At the end" }]);
  assert.equal(s.read()[0].title, "At the end");
});
test("control characters never reach a title", () => {
  const s = store();
  s.claude("c", [user("a\u001b[31mred\u0007")]);
  assert.doesNotMatch(s.read()[0].title, /[\u0000-\u001f\u007f-\u009f]/);
});
test("newest come first and since leaves out older files", () => {
  const s = store();
  s.claude("old", [user("x")], 1_000_000);
  s.claude("new", [user("x")], 9_000_000);
  assert.deepEqual(s.read().map((c) => c.id), ["new", "old"]);
  assert.deepEqual(s.read(5_000_000).map((c) => c.id), ["new"]);
});
test("missing stores read as empty", () => {
  assert.deepEqual(readConversations({ claudeDir: "/nope", piDir: "/nope" }), []);
});
test("recent picks the newest few per project and skips old, hidden and deleted folders", () => {
  const day = 86_400_000, now = 100 * day;
  // Not under tmpdir: that counts as hidden.
  const here = import.meta.dirname, other = join(here, "..");
  const c = (id: string, folder: string, modified: number): Conversation => ({ key: "claude:" + id, agent: "claude", id, title: id, folder, file: "", modified });
  const cs = [...Array.from({ length: 12 }, (_, i) => c("n" + i, here, now - i)), c("old", other, now - 15 * day), c("tmp", "/private/tmp", now), c("gone", "/nope/x", now)];
  const projects = [{ name: "t", folder: here, agent: "claude" as const }];
  const r = pickRecent(cs, { recentPerProject: 10, days: 14, projects }, homedir(), now);
  assert.deepEqual([...r.keys()], [here]);
  assert.deepEqual(r.get(here)!.map((x) => x.id), Array.from({ length: 10 }, (_, i) => "n" + i));
});
test("a title cut at a space does not end in one", () => {
  assert.equal(cleanTitle("x".repeat(59) + " more"), "x".repeat(59));
});
test("a conversation kept in another project counts there", () => {
  const now = Date.now(), folder = import.meta.dirname;
  const a = { name: "a", folder: "/h/a", agent: "claude" as const };
  const c: Conversation = { key: "pi:1", agent: "pi", id: "1", title: "t", folder, file: "", modified: now };
  const r = pickRecent([c], { recentPerProject: 10, days: 14, projects: [a] }, homedir(), now, new Map([["pi:1", a]]));
  assert.deepEqual([...r.keys()], ["/h/a"]);
});
test("only untitled conversations carry their opening messages", () => {
  const s = store();
  s.claude("a", [user("one"), user("two")]);
  s.claude("b", [user("one"), { type: "ai-title", aiTitle: "Named" }]);
  const by = Object.fromEntries(s.read().map((c) => [c.id, c.opening]));
  assert.equal(by.a, "one\ntwo");
  assert.equal(by.b, undefined);
});
