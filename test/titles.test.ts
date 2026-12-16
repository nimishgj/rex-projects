import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Conversation } from "../src/conversations.ts";
import { nameConversations, withShortTitles } from "../src/titles.ts";

const conv = (id: string, opening?: string): Conversation => ({ key: `pi:${id}`, agent: "pi", id, title: `raw ${id}`, folder: "/h", file: "", modified: 1, ...(opening ? { opening } : {}) });
/** Puts a fake `claude` first on PATH. It saves its input and prints `reply`. */
function fakeClaude(reply: string, code = 0) {
  const d = mkdtempSync(join(tmpdir(), "rp-claude-"));
  writeFileSync(join(d, "reply"), reply);
  writeFileSync(join(d, "claude"), `#!/bin/sh\necho "$@" > "${d}/args"\ncat > "${d}/input"\ncat "${d}/reply"\nexit ${code}\n`);
  chmodSync(join(d, "claude"), 0o755);
  process.env.PATH = `${d}:${process.env.PATH}`;
  return { home: mkdtempSync(join(tmpdir(), "rp-home-")), input: () => readFileSync(join(d, "input"), "utf8"), args: () => readFileSync(join(d, "args"), "utf8"), called: () => existsSync(join(d, "args")) };
}

test("untitled conversations are named once and remembered", () => {
  const f = fakeClaude('Here:\n```json\n["Sentinel code analysis","OTel schema review"]\n```');
  const cs = [conv("1", "ANALYSIS ONLY"), conv("2", "check the schema")];
  assert.equal(nameConversations(cs, f.home), undefined);
  assert.ok(f.input().includes("ANALYSIS ONLY") && f.input().includes("check the schema"));
  assert.match(f.args(), /--model haiku/);
  assert.match(f.args(), /--no-session-persistence/);
  assert.deepEqual(withShortTitles(cs, f.home).map((c) => c.title), ["Sentinel code analysis", "OTel schema review"]);
  const again = fakeClaude("[]");
  nameConversations(cs, f.home);
  assert.equal(again.called(), false);
});
test("a conversation with its own title is never sent", () => {
  const f = fakeClaude("[]");
  nameConversations([conv("1")], f.home);
  assert.equal(f.called(), false);
  assert.equal(withShortTitles([conv("1")], f.home)[0].title, "raw 1");
});
test("a failure or a wrong answer keeps the old titles and says so", () => {
  for (const f of [fakeClaude("no", 1), fakeClaude("not json"), fakeClaude('["only one"]'), fakeClaude('[1,2]')]) {
    const cs = [conv("1", "a"), conv("2", "b")];
    assert.match(nameConversations(cs, f.home)!, /could not name/i);
    assert.deepEqual(withShortTitles(cs, f.home).map((c) => c.title), ["raw 1", "raw 2"]);
  }
});
test("a title is cleaned before it is used", () => {
  const f = fakeClaude(JSON.stringify(["bad\u001b[31m\n title"]));
  const cs = [conv("1", "a")];
  nameConversations(cs, f.home);
  assert.equal(withShortTitles(cs, f.home)[0].title, "bad [31m title");
});
test("a damaged title file is ignored", () => {
  const f = fakeClaude("[]");
  mkdirSync(join(f.home, ".cache/rex-projects"), { recursive: true });
  writeFileSync(join(f.home, ".cache/rex-projects/titles.json"), "{oops");
  assert.equal(withShortTitles([conv("1", "a")], f.home)[0].title, "raw 1");
});
