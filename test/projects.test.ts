import { test } from "node:test";
import assert from "node:assert/strict";
import { addProjects, isHidden, projectFor } from "../src/projects.ts";
import type { Project } from "../src/config.ts";

const p = (name: string, folder: string, exact = false): Project => ({ name, folder, agent: "claude", ...(exact ? { exact } : {}) });
const all = [p("base14", "/h/w/base14"), p("capo", "/h/w/base14/apps/capo")];

test("a folder belongs to the deepest project containing it", () => {
  assert.equal(projectFor("/h/w/base14/apps/capo/ui", all, "/h")?.name, "capo");
  assert.equal(projectFor("/h/w/base14/docs", all, "/h")?.name, "base14");
});
test("a sibling folder sharing a name prefix is not contained", () => {
  assert.equal(projectFor("/h/w/base14-infra", all, "/h"), undefined);
});
test("home and ~/github match only themselves", () => {
  const ps = [p("home", "/h"), p("github", "/h/github")];
  assert.equal(projectFor("/h", ps, "/h")?.name, "home");
  assert.equal(projectFor("/h/github", ps, "/h")?.name, "github");
  assert.equal(projectFor("/h/github/x", ps, "/h"), undefined);
});
test("an exact project does not collect subfolders", () => {
  assert.equal(projectFor("/h/a/b", [p("a", "/h/a", true)], "/h"), undefined);
});
test("new folders sharing a last part are named with their parent", () => {
  assert.deepEqual(addProjects(["/h/a/api", "/h/b/api"], [], "/h").map((x) => x.name), ["a/api", "b/api"]);
});
test("an existing name is kept when a new folder clashes with it", () => {
  const r = addProjects(["/h/b/api"], [p("api", "/h/a/api")], "/h");
  assert.deepEqual(r.map((x) => x.name), ["api", "b/api"]);
});
test("adding the same folders twice changes nothing", () => {
  const once = addProjects(["/h/a", "/h/a/b"], [], "/h");
  assert.equal(once.length, 2);
  assert.deepEqual(addProjects(["/h/a", "/h/a/b"], once, "/h"), once);
  assert.deepEqual(once[0], { name: "a", folder: "/h/a", agent: "claude", exact: true });
});
test("no new project takes the reserved name fleet", () => {
  assert.equal(addProjects(["/h/x/fleet"], [], "/h")[0].name, "x/fleet");
});
test("only temporary folders are hidden", () => {
  for (const f of ["/tmp", "/tmp/x", "/private/tmp/x", "/var/folders/a", "/private/var/folders/a"]) assert.equal(isHidden(f), true, f);
  for (const f of ["/h/tmp", "/tmpfoo"]) assert.equal(isHidden(f), false, f);
});
