import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fakeRex } from "./fake.ts";

const RP = join(import.meta.dirname, "../bin/rp.ts");
function setup(extra: [string, unknown][] = []) {
  const h = realpathSync(mkdtempSync(join(tmpdir(), "rp-home-")));
  for (const d of ["a", "b", "elsewhere", ".config/rex-projects", ".claude/projects/p"]) mkdirSync(join(h, d), { recursive: true });
  writeFileSync(join(h, ".config/rex-projects/config.json"), JSON.stringify({ projects: [{ name: "a", folder: "~/a", agent: "pi" }, { name: "b", folder: "~/b" }] }));
  const f = fakeRex([...extra, ["ls --json", { sessions: [{ session_id: "sa", label: "a" }, { session_id: "sx", label: "other" }] }],
    ["session inspect", { windows: [] }], ["session.create", { session_id: "made" }], ["session.new_window", { window_id: "w" }], ["whoami", { session_id: "sa" }]]);
  const rp = (...args: string[]) => {
    const r = spawnSync(process.execPath, [RP, ...args], { encoding: "utf8", cwd: join(h, "elsewhere"), env: { ...process.env, HOME: h, RP_REX: f.bin } });
    return { ...r, json: () => JSON.parse(r.stdout), made: () => JSON.parse(f.calls().find((c) => c.includes("session.new_window"))!.at(-1)!) };
  };
  return { h, f, rp };
}

test("a new agent starts in the project's folder, in the project's session", () => {
  const { h, rp } = setup();
  const r = rp("new", "claude", "--project", "a", "--json");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.json(), { session_id: "sa", window_id: "w" });
  const o = r.made().layout.block.options;
  assert.equal(o.cwd, join(h, "a"));
  assert.match(r.made().layout.block.label, /^rp:claude:[0-9a-f-]{36}$/);
  assert.ok(o.command.includes("--start"));
  for (const k of ["RP_NODE", "RP_BIN", "RP_REX"]) assert.ok(isAbsolute(o.env[k]), k);
});
test("--dir changes the folder but not the project", () => {
  const { h, rp } = setup();
  const r = rp("new", "pi", "--project", "a", "--dir", "~/elsewhere", "--json");
  assert.equal(r.made().session_id, "sa");
  assert.equal(r.made().layout.block.options.cwd, join(h, "elsewhere"));
  assert.match(r.made().layout.block.label, /#pinned$/);
  assert.equal(r.made().layout.block.options.env.RP_PINNED, "1");
});
test("without --project the current Rex session decides", () => {
  assert.equal(setup().rp("new", "claude", "--json").made().session_id, "sa");
});
test("a project without a session gets one", () => {
  assert.equal(setup().rp("new", "claude", "--project", "b", "--json").json().session_id, "made");
});
test("an unknown project, folder or agent is named in the error", () => {
  const { rp } = setup();
  for (const [args, word] of [[["new", "claude", "--project", "zzz"], "zzz"], [["new", "claude", "--project", "a", "--dir", "/nope/q"], "/nope/q"], [["new", "gpt"], "gpt"], [["new", "claude", "--bogus"], "bogus"]] as const) {
    const r = rp(...args);
    assert.equal(r.status, 1, args.join(" "));
    assert.ok(r.stderr.includes(word), r.stderr);
  }
});
test("menu knows the project of a project session only", () => {
  const { rp } = setup();
  assert.equal(rp("menu", "--session", "sa").json().project.name, "a");
  const other = rp("menu", "--session", "sx").json();
  assert.equal(other.project, undefined);
  assert.deepEqual(other.projects.map((p: any) => p.name), ["a", "b"]);
});
const saved = (h: string, id: string, folder: string, text = "hello") =>
  writeFileSync(join(h, `.claude/projects/p/${id}.jsonl`), JSON.stringify({ type: "user", cwd: folder, entrypoint: "cli", message: { role: "user", content: text } }) + "\n");
test("list gives palette items without temporary folders", () => {
  const { h, rp } = setup();
  // The test home is itself in a temporary folder, so use a real one.
  saved(h, "1", import.meta.dirname);
  saved(h, "2", "/private/tmp/x");
  const items = rp("list", "--json").json();
  assert.deepEqual(items.map((i: any) => [i.id, i.title]), [["claude:1", "claude · hello"]]);
  assert.equal(typeof items[0].detail, "string");
});
test("show returns an existing tab", () => {
  const { h, f, rp } = setup([["session inspect sx", { windows: [{ window_id: "w7", label: "x", layers: [{ blocks: [{ block_id: "b7", label: "rp:claude:1" }] }] }] }]]);
  saved(h, "1", join(h, "a"));
  assert.deepEqual(rp("show", "claude:1", "--json").json(), { session_id: "sx", window_id: "w7" });
  assert.ok(!f.calls().some((c) => c.includes("session.new_window")));
});
test("show opens a conversation that has no tab, in its project", () => {
  const { h, rp } = setup();
  saved(h, "1", join(h, "a"));
  const r = rp("show", "claude:1", "--json");
  assert.deepEqual(r.json(), { session_id: "sa", window_id: "w" });
  assert.ok(r.made().layout.block.options.command.includes("--start"));
});
test("show names a deleted folder and opens nothing", () => {
  const { h, f, rp } = setup();
  saved(h, "1", "/nope/gone");
  const r = rp("show", "claude:1", "--json");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Folder no longer exists: \/nope\/gone/);
  assert.ok(!f.calls().some((c) => c.includes("session.new_window")));
});
test("show skips a tab that has moved on to another conversation", () => {
  const { h, rp } = setup([["session inspect sx", { windows: [{ window_id: "w7", label: "x", layers: [{ blocks: [{ block_id: "b7", label: "rp:claude:1" }] }] }] }],
    ["-b b7", { last_exit: null, foreground: { pid: 77, argv0: "claude", cwd: "/w" } }]]);
  writeFileSync(join(h, ".claude/projects/p/1.jsonl"), "");
  mkdirSync(join(h, ".claude/sessions"));
  writeFileSync(join(h, ".claude/sessions/77.json"), JSON.stringify({ pid: 77, sessionId: "2" }));
  saved(h, "1", join(h, "a"));
  assert.equal(rp("show", "claude:1", "--json").json().window_id, "w");
});
test("tabs use the Node path the shortcut was installed with", () => {
  process.env.RP_NODE = "/bin/ls"; // any file that exists
  try {
    assert.equal(setup().rp("new", "pi", "--project", "a").made().layout.block.options.env.RP_NODE, "/bin/ls");
  } finally { delete process.env.RP_NODE; }
});
test("sync names untitled conversations, and a dry run does not", () => {
  const { h, f, rp } = setup();
  const work = import.meta.dirname; // a folder that isn't temporary
  saved(h, "1", work, "please look at this long thing");
  mkdirSync(join(h, "bin"));
  writeFileSync(join(h, "bin/claude"), `#!/bin/sh\ncat > /dev/null\necho x >> "${h}/asked"\necho '["Long thing review"]'\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = `${join(h, "bin")}:${path}`;
  try {
    assert.match(rp("--dry-run").stdout, /1 untitled/);
    assert.ok(!existsSync(join(h, "asked")));
    const r = rp();
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.made().window_label, "○ Long thing review");
  } finally { process.env.PATH = path; }
});
