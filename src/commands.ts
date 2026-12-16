import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { apply, createTab, describe } from "./apply.ts";
import { type Agent, CONFIG_PATH, type Config, expandHome, loadConfig, type Project, RESERVED, saveConfig, shortenHome } from "./config.ts";
import { type Conversation, pickRecent } from "./conversations.ts";
import { keyOf, type Snapshot, snapshot } from "./live.ts";
import { keptIn, planSync, projectSessions, skippedTabs } from "./plan.ts";
import { addProjects, isHidden, projectFor } from "./projects.ts";
import { api, rexJson } from "./rex.ts";
import { nameConversations, savedConversations, untitled, withShortTitles } from "./titles.ts";

type Place = { session_id: string; window_id: string };
const saveIfGrown = (config: Config, projects: Project[]) => {
  if (projects.length !== config.projects.length) saveConfig(CONFIG_PATH, { ...config, projects });
};

export function sync(dryRun: boolean): boolean {
  const home = homedir(), now = Date.now();
  const config = loadConfig(CONFIG_PATH);
  const live = snapshot(home);
  const all = savedConversations(home);
  const recent = all.filter((c) => c.modified >= now - config.days * 86_400_000);
  const kept = keptIn(live, config.projects);
  const folders = [...live.tabs.filter((t) => t.sessionLabel !== RESERVED).flatMap((t) => t.running), ...recent].filter((x) => !kept.has(x.key)).map((x) => x.folder);
  const projects = addProjects(folders.filter((f) => f && !isHidden(f) && existsSync(f)), config.projects, home);
  let picked = pickRecent(recent, { ...config, projects }, home, now, kept);

  const running = live.tabs.filter((t) => t.sessionLabel !== RESERVED).flatMap((t) => t.running);
  const keys = new Set(running.map((r) => r.key));
  let shown: Conversation[] = [...new Set([...all.filter((c) => keys.has(c.key)), ...[...picked.values()].flat()])];
  const unnamed = untitled(shown, home).length;
  if (unnamed && dryRun) console.log(`${unnamed} untitled conversations would get a short title from Claude Haiku.`);
  const problem = dryRun ? undefined : nameConversations(shown, home);
  if (problem) console.error(problem);
  shown = withShortTitles(shown, home);
  picked = new Map([...picked].map(([folder, cs]) => [folder, withShortTitles(cs, home)]));
  const poor = new Set(untitled(shown, home).map((c) => c.key));
  for (const r of running) {
    const title = shown.find((c) => c.key === r.key)?.title;
    if (title && (!r.title || !poor.has(r.key))) r.title = title;
  }
  const steps = planSync(live, picked, projects, home);
  console.log(describe(steps));
  for (const t of skippedTabs(live)) console.log(`left alone   ${t.sessionLabel} / ${t.label}  (runs in ${t.running[0].folder})`);
  if (dryRun) return true;
  saveIfGrown(config, projects);
  const { failed } = apply(steps);
  for (const f of failed) console.error(`failed: ${f}`);
  return !failed.length;
}

/** The project's Rex session, created when it has none. */
function ensureSession(project: Project, config: Config, live?: Snapshot): string {
  const named = rexJson(["ls"]).sessions.find((s: any) => s.label === project.name);
  if (named) return named.session_id;
  const home = homedir(), now = Date.now();
  const recent = pickRecent(savedConversations(home, now - config.days * 86_400_000), config, home, now);
  return projectSessions(live ?? snapshot(home), recent, config.projects).get(project.name) ?? api("session.create", { label: project.name }).session_id;
}

export function menu(sessionId?: string): { project?: Project; projects: Project[] } {
  const { projects } = loadConfig(CONFIG_PATH);
  const label = rexJson(["ls"]).sessions.find((s: any) => s.session_id === sessionId)?.label;
  const project = projects.find((p) => p.name === label);
  return { ...(project ? { project } : {}), projects };
}

export function newAgent(agent: string, o: { project?: string; dir?: string }): Place {
  if (agent !== "claude" && agent !== "pi") throw new Error(`"${agent}" is not claude or pi`);
  const config = loadConfig(CONFIG_PATH);
  const project = o.project
    ? config.projects.find((p) => p.name === o.project)
    : (menu(rexJson(["whoami"]).session_id).project ?? projectFor(process.cwd(), config.projects, homedir()));
  if (!project) throw new Error(o.project ? `no project named "${o.project}" in ${shortenHome(CONFIG_PATH)}` : "this isn't a project session or folder; add --project NAME");
  const folder = o.dir ? resolve(expandHome(o.dir)) : project.folder;
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`no such folder: ${folder}`);
  const id = randomUUID();
  const pinned = projectFor(folder, config.projects, homedir()) !== project;
  return createTab(ensureSession(project, config), { key: `${agent}:${id}`, agent: agent as Agent, id, title: "New session", folder, file: "", modified: 0 }, true, pinned);
}

/** Every saved conversation, as items for Rex's command palette. */
export function list(): object[] {
  return savedConversations()
    .filter((c) => !isHidden(c.folder))
    .slice(0, 2000)
    .map((c) => ({
      id: c.key,
      title: `${c.agent} · ${c.title}`,
      subtitle: shortenHome(c.folder),
      detail: new Date(c.modified).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
    }));
}

export function show(key: string): Place {
  const home = homedir();
  const c = savedConversations(home).find((x) => x.key === key);
  if (!c) throw new Error(`no conversation ${key}`);
  const live = snapshot(home);
  const tab = live.tabs.find((t) => t.running.some((r) => r.key === key)) ?? live.tabs.find((t) => !t.running.length && t.blocks.some((b) => !b.exited && keyOf(b.label) === key));
  if (tab) return { session_id: tab.sessionId, window_id: tab.windowId };
  if (!existsSync(c.folder)) throw new Error(`Folder no longer exists: ${c.folder}`);
  const config = loadConfig(CONFIG_PATH);
  const projects = addProjects([c.folder], config.projects, home);
  saveIfGrown(config, projects);
  return createTab(ensureSession(projectFor(c.folder, projects, home)!, { ...config, projects }, live), c, true);
}
