#!/usr/bin/env node
import { homedir } from "node:os";
import { apply, describe } from "../src/apply.ts";
import { CONFIG_PATH, loadConfig, saveConfig } from "../src/config.ts";
import { pickRecent, readConversations, stores } from "../src/conversations.ts";
import { existsSync } from "node:fs";
import { snapshot } from "../src/live.ts";
import { open } from "../src/open.ts";
import { planSync, skippedTabs } from "../src/plan.ts";
import { addProjects, isHidden } from "../src/projects.ts";

const USAGE = `Usage:
  rp [sync] [--dry-run]   Put every Claude and pi session under its project in Rex`;

function sync(dryRun: boolean): void {
  const home = homedir(), now = Date.now();
  const config = loadConfig(CONFIG_PATH);
  const live = snapshot(home);
  const all = readConversations(stores(home));
  const titles = new Map(all.map((c) => [c.key, c.title]));
  for (const r of live.tabs.flatMap((t) => t.running)) r.title ??= titles.get(r.key);
  const recent = all.filter((c) => c.modified >= now - config.days * 86_400_000);
  const folders = [...live.tabs.filter((t) => t.sessionLabel !== "fleet").flatMap((t) => t.running), ...recent].map((x) => x.folder);
  const projects = addProjects(folders.filter((f) => f && !isHidden(f) && existsSync(f)), config.projects, home);
  const steps = planSync(live, pickRecent(recent, { ...config, projects }, home, now), projects, home);
  console.log(describe(steps));
  for (const t of skippedTabs(live)) console.log(`left alone   ${t.sessionLabel} / ${t.label}  (runs in ${t.running[0].folder})`);
  if (dryRun) return;
  if (projects.length !== config.projects.length) saveConfig(CONFIG_PATH, { ...config, projects });
  const { failed } = apply(steps);
  for (const f of failed) console.error(`failed: ${f}`);
  if (failed.length) process.exitCode = 1;
}

try {
  const [command = "sync", ...rest] = process.argv[2]?.startsWith("--") ? ["sync", ...process.argv.slice(2)] : process.argv.slice(2);
  const unknown = rest.filter((a) => a !== "--dry-run");
  if (command === "sync" && !unknown.length) sync(rest.includes("--dry-run"));
  else if (command === "open" && rest[3] === "--next") await open(rest[0], rest[1], rest[2], rest[4]);
  else {
    console.error(USAGE);
    process.exitCode = command === "help" || rest.includes("--help") ? 0 : 2;
  }
} catch (e: any) {
  console.error(`rp: ${e.message}`);
  process.exitCode = 1;
}
