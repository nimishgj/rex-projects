import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function run(input: string, args: string[], body = "") {
  const d = mkdtempSync(join(tmpdir(), "rp-tab-")), log = join(d, "log"), bin = join(d, "rp.js");
  writeFileSync(bin, `const fs=require("fs");const a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(a)+"\\n");${body}`);
  const r = spawnSync(join(import.meta.dirname, "../bin/rp-tab"), args, { input, encoding: "utf8", timeout: 5000, env: { ...process.env, RP_NODE: process.execPath, RP_BIN: bin } });
  return { ...r, opened: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [] };
}
const nasty = `it's "x" $(touch nope) \\n %s`;

test("nothing starts until Enter is pressed, and closed input ends the tab", () => {
  const r = run("", ["claude:1", nasty, "/a b"]);
  assert.deepEqual(r.opened, []);
  assert.equal(r.signal, null);
  assert.ok(r.stdout.includes(nasty) && r.stdout.includes("/a b") && r.stdout.includes("Press Enter to open"));
});
test("Enter opens the conversation with its details unchanged", () => {
  const r = run("\n", ["claude:1", nasty, "/a b"]);
  assert.deepEqual([r.opened[0][0], ...r.opened[0].slice(-4)], ["open", "--", "claude:1", nasty, "/a b"]);
});
test("the prompt then offers the conversation left open", () => {
  const r = run("\n\n", ["claude:1", "One", "/a"], `fs.writeFileSync(a[2],"pi:2\\nTwo\\n/b\\n")`);
  assert.deepEqual(r.opened.map((a) => a.slice(-3)), [["claude:1", "One", "/a"], ["pi:2", "Two", "/b"]]);
});
test("--start opens at once", () => {
  assert.equal(run("", ["--start", "claude:1", "T", "/a"]).opened.length, 1);
});
