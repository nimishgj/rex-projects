import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeRex } from "./fake.ts";
import { agentCommand } from "../src/open.ts";

const RP = join(import.meta.dirname, "../bin/rp.ts");

/** A home folder whose zsh finds a fake `claude` that records how it was started. */
function home(claude: string) {
  const h = mkdtempSync(join(tmpdir(), "rp-home-"));
  mkdirSync(join(h, ".claude/sessions"), { recursive: true });
  mkdirSync(join(h, ".claude/projects/p"), { recursive: true });
  mkdirSync(join(h, "work dir"));
  mkdirSync(join(h, "bin"));
  writeFileSync(join(h, "bin/claude"), `#!/bin/sh\necho "$PWD|$*" > "${h}/started"\n${claude}\n`);
  chmodSync(join(h, "bin/claude"), 0o755);
  writeFileSync(join(h, ".zshrc"), `export PATH="${h}/bin:$PATH"\n`);
  return h;
}
const open = (h: string, rex: string, folder = join(h, "work dir"), title = "Title") => {
  const next = join(h, "next");
  const r = spawnSync(process.execPath, [RP, "open", "--next", next, "--", "claude:c-1", title, folder], { encoding: "utf8", env: { ...process.env, HOME: h, ZDOTDIR: h, RP_REX: rex } });
  return { ...r, next: existsSync(next) ? readFileSync(next, "utf8").split("\n") : [] };
};
const WHO: [string, unknown] = ["whoami", { session_id: "s1", window_id: "w1", block_id: "b1" }];

test("each agent is resumed or started with its own flags", () => {
  const flag = (agent: "claude" | "pi", exists: boolean) => agentCommand(agent, "i", "/d", exists).env.RP_FLAG;
  assert.deepEqual([flag("claude", true), flag("claude", false), flag("pi", true), flag("pi", false)], ["--resume", "--session-id", "--session", "--session-id"]);
});
test("a saved conversation resumes in its folder and the dot follows it", () => {
  const h = home(":"), f = fakeRex([WHO]);
  writeFileSync(join(h, ".claude/projects/p/c-1.jsonl"), "{}\n");
  const r = open(h, f.bin);
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(join(h, "started"), "utf8"), /work dir\|--resume c-1\n/);
  assert.deepEqual(f.calls().filter((c) => c.includes("session.set_window_label")).map((c) => JSON.parse(c.at(-1)!).label), ["● claude · Title", "○ claude · Title"]);
  assert.deepEqual(r.next.slice(0, 3), ["claude:c-1", "Title", join(h, "work dir")]);
});
test("after the conversation changes, the new one is offered next", () => {
  const h = home(`echo "{\\"pid\\":$$,\\"sessionId\\":\\"c-2\\"}" > "$HOME/.claude/sessions/$$.json"
echo '{"type":"user","cwd":"/w","entrypoint":"cli","message":{"role":"user","content":"second"}}' > "$HOME/.claude/projects/p/c-2.jsonl"
sleep 3; rm "$HOME/.claude/sessions/$$.json"`);
  const f = fakeRex([WHO]);
  const r = open(h, f.bin);
  assert.deepEqual(r.next.slice(0, 2), ["claude:c-2", "second"]);
  assert.equal(JSON.parse(f.calls().find((c) => c.includes("session.set_block_label"))!.at(-1)!).label, "rp:claude:c-2");
});
test("a deleted folder starts nothing", () => {
  const h = home(":"), r = open(h, fakeRex([WHO]).bin, "/nope/gone");
  assert.match(r.stdout, /Folder no longer exists: \/nope\/gone/);
  assert.ok(!existsSync(join(h, "started")));
});
test("a conversation already running is not started again", async () => {
  const h = home(":");
  // A real process that ps reports as "claude".
  const other = spawn("/bin/sh", ["-c", "exec -a claude sleep 20"]);
  try {
    await new Promise((r) => setTimeout(r, 200));
    writeFileSync(join(h, `.claude/sessions/${other.pid}.json`), JSON.stringify({ pid: other.pid, sessionId: "c-1" }));
    const f = fakeRex([WHO, ["ls --json", { sessions: [{ session_id: "s9", label: "capo" }] }],
      ["session inspect s9", { windows: [{ window_id: "w9", label: "● fix", layers: [{ blocks: [{ block_id: "b9", label: "shell" }] }] }] }],
      ["-b b9", { last_exit: null, foreground: { pid: other.pid, argv0: "claude", cwd: "/w" } }], ["session.select", { fail: "Remote Control is off" }]]);
    const r = open(h, f.bin);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Already running in capo \/ ● fix/);
    assert.ok(f.calls().some((c) => c.join(" ").includes("session.select session_id=s9 window_id=w9")));
    assert.ok(!existsSync(join(h, "started")));
  } finally {
    other.kill();
  }
});
test("a title that looks like an option is just a title", () => {
  const h = home(":"), r = open(h, fakeRex([WHO]).bin, join(h, "work dir"), "--help me");
  assert.ok(existsSync(join(h, "started")), r.stderr);
  assert.equal(r.next[1], "--help me");
});
for (const [kind, zshrc] of [["a plain command", ""], ["a zsh function", 'claude() { command claude "$@" }\n'], ["an alias", "alias claude='command claude'\n"]])
  test(`Ctrl-Z does not lose an agent started as ${kind}`, () => {
    const h = home(`kill -TSTP $$\nkill -TSTP $$\necho yes > "$HOME/continued"`);
    writeFileSync(join(h, ".zshrc"), readFileSync(join(h, ".zshrc"), "utf8") + zshrc);
    // script gives it a terminal, which job control needs.
    const r = spawnSync("/usr/bin/script", ["-q", "/dev/null", process.execPath, RP, "open", "--next", join(h, "next"), "--", "claude:c-1", "T", join(h, "work dir")],
      { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", timeout: 10_000, env: { ...process.env, HOME: h, ZDOTDIR: h, RP_REX: fakeRex([WHO]).bin } });
    assert.ok(existsSync(join(h, "continued")), r.stdout);
    assert.equal(r.signal, null);
  });
test("switching to a conversation from another folder offers that folder", () => {
  const h = home(`echo "{\\"pid\\":$$,\\"sessionId\\":\\"c-2\\"}" > "$HOME/.claude/sessions/$$.json"
echo '{"type":"user","cwd":"/w","entrypoint":"cli","message":{"role":"user","content":"second"}}' > "$HOME/.claude/projects/p/c-2.jsonl"
sleep 3; rm "$HOME/.claude/sessions/$$.json"`);
  assert.equal(open(h, fakeRex([WHO]).bin).next[2], "/w");
});
test("a cleared conversation without messages is offered as a new session", () => {
  const h = home(`echo "{\\"pid\\":$$,\\"sessionId\\":\\"c-2\\"}" > "$HOME/.claude/sessions/$$.json"; sleep 3; rm "$HOME/.claude/sessions/$$.json"`);
  assert.deepEqual(open(h, fakeRex([WHO]).bin).next.slice(0, 2), ["claude:c-2", "New session"]);
});
test("a tab kept in its project stays marked when its conversation changes", () => {
  const h = home(`echo "{\\"pid\\":$$,\\"sessionId\\":\\"c-2\\"}" > "$HOME/.claude/sessions/$$.json"; sleep 3; rm "$HOME/.claude/sessions/$$.json"`);
  const f = fakeRex([WHO]);
  process.env.RP_PINNED = "1";
  try { open(h, f.bin); } finally { delete process.env.RP_PINNED; }
  assert.equal(JSON.parse(f.calls().find((c) => c.includes("session.set_block_label"))!.at(-1)!).label, "rp:claude:c-2#pinned");
});
