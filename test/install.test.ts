import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeRex } from "./fake.ts";

const ROOT = join(import.meta.dirname, "..");
function setup(init?: string, answers: [string, unknown][] = []) {
  const h = mkdtempSync(join(tmpdir(), "rp-home-")), dir = join(h, ".config/rex");
  mkdirSync(dir, { recursive: true });
  if (init !== undefined) writeFileSync(join(dir, "init.lua"), init);
  const f = fakeRex(answers);
  const install = () => spawnSync(process.execPath, [join(ROOT, "bin/rp.ts"), "install"], { encoding: "utf8", env: { ...process.env, HOME: h, RP_REX: f.bin } });
  return { h, dir, f, install, init: () => readFileSync(join(dir, "init.lua"), "utf8") };
}

test("install adds one line, keeps a backup and changes nothing the second time", () => {
  const before = "-- mine\nrex.bind('cmd+e', 'x')"; // no newline at the end
  const s = setup(before);
  const r = s.install();
  assert.equal(r.status, 0, r.stderr);
  const after = s.init();
  assert.ok(after.startsWith(before + "\n"));
  assert.equal(after.match(/dofile/g)!.length, 1);
  const backups = () => readdirSync(s.dir).filter((f) => f.startsWith("init.lua.bak"));
  assert.equal(readFileSync(join(s.dir, backups()[0]), "utf8"), before);
  assert.equal(s.install().status, 0);
  assert.equal(s.init(), after);
  assert.equal(backups().length, 1);
  assert.equal(realpathSync(join(s.h, ".local/bin/rp")), join(ROOT, "bin/rp.ts"));
  assert.ok(s.f.calls().some((c) => c.join(" ") === "config reload"));
});
test("install works without an init.lua", () => {
  const s = setup();
  assert.equal(s.install().status, 0);
  assert.match(s.init(), /dofile/);
});
test("the Lua file has real paths filled in", () => {
  const s = setup("");
  s.install();
  const lua = readFileSync(join(s.dir, "rex-projects.lua"), "utf8");
  assert.ok(lua.includes(join(ROOT, "bin/rp.ts")) && lua.includes(s.f.bin));
  assert.doesNotMatch(lua, /@[A-Z]+@/);
  assert.match(lua, /RP_NODE = NODE/);
});
test("a config Rex rejects is put back", () => {
  const s = setup("-- mine\n", [["config check", { fail: "bad lua" }]]);
  const r = s.install();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bad lua/);
  assert.equal(s.init(), "-- mine\n");
  assert.ok(!s.f.calls().some((c) => c.join(" ") === "config reload"));
});
test("another program named rp is not replaced", () => {
  const s = setup("");
  mkdirSync(join(s.h, ".local/bin"), { recursive: true });
  writeFileSync(join(s.h, ".local/bin/rp"), "mine");
  s.install();
  assert.equal(readFileSync(join(s.h, ".local/bin/rp"), "utf8"), "mine");
  assert.ok(existsSync(join(s.dir, "rex-projects.lua")));
});
