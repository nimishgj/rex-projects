import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, saveConfig } from "../src/config.ts";

const file = () => join(mkdtempSync(join(tmpdir(), "rp-")), "sub", "config.json");
const inDir = (text: string) => { const f = join(mkdtempSync(join(tmpdir(), "rp-")), "config.json"); writeFileSync(f, text); return f; };

test("a missing config gives the defaults", () => {
  assert.deepEqual(loadConfig(file()), { recentPerProject: 10, days: 14, projects: [] });
});
test("bad JSON is reported with the path and left alone", () => {
  const f = inDir("{bad");
  assert.throws(() => loadConfig(f), (e: Error) => e.message.includes(f));
  assert.equal(readFileSync(f, "utf8"), "{bad");
});
test("bad fields are reported by name", () => {
  for (const [text, word] of [['{"days":"x"}', "days"], ['{"projects":[{"name":"a"}]}', "folder"],
    ['{"projects":[{"name":"a","folder":"/a","agent":"gpt"}]}', "agent"],
    ['{"projects":[{"name":"a","folder":"/a"},{"name":"a","folder":"/b"}]}', "a"],
    ['{"projects":[{"name":"fleet","folder":"/a"}]}', "fleet"]])
    assert.throws(() => loadConfig(inDir(text)), new RegExp(word));
});
test("a saved config loads back the same, with ~ on disk", () => {
  const f = file();
  const c = { recentPerProject: 3, days: 2, projects: [{ name: "a", folder: join(homedir(), "x"), agent: "pi" as const }] };
  saveConfig(f, c);
  assert.match(readFileSync(f, "utf8"), /"~\/x"/);
  assert.deepEqual(loadConfig(f), c);
});
test("agent is claude when a project leaves it out", () => {
  assert.equal(loadConfig(inDir('{"projects":[{"name":"a","folder":"~/a/"}]}')).projects[0].agent, "claude");
  assert.equal(loadConfig(inDir('{"projects":[{"name":"a","folder":"~/a/"}]}')).projects[0].folder, join(homedir(), "a"));
});
