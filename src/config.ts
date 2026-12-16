import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

export type Agent = "claude" | "pi";
/** `exact` projects hold only their own folder; others also hold subfolders without a project of their own. */
export type Project = { name: string; folder: string; agent: Agent; exact?: boolean };
export type Config = { recentPerProject: number; days: number; projects: Project[] };

export const CONFIG_PATH = join(homedir(), ".config", "rex-projects", "config.json");
export const RESERVED = "fleet";

export function expandHome(path: string): string {
  return path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;
}
export function shortenHome(path: string): string {
  const home = homedir();
  return path === home ? "~" : path.startsWith(home + "/") ? "~" + path.slice(home.length) : path;
}

export function loadConfig(path: string): Config {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e: any) {
    if (e.code === "ENOENT") return { recentPerProject: 10, days: 14, projects: [] };
    throw e;
  }
  const fail = (why: string): never => {
    throw new Error(`${path}: ${why}`);
  };
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch (e: any) {
    return fail(e.message);
  }
  const count = (key: string, fallback: number): number => {
    const v = raw[key] ?? fallback;
    return typeof v === "number" && v >= 0 ? v : fail(`"${key}" must be a number`);
  };
  if (raw.projects !== undefined && !Array.isArray(raw.projects)) fail('"projects" must be a list');
  const names = new Set<string>();
  const projects = (raw.projects ?? []).map((p: any): Project => {
    if (typeof p?.name !== "string" || !p.name) fail('every project needs a "name"');
    if (p.name === RESERVED) fail(`a project can't be named "${RESERVED}"; pi-fleet uses that session`);
    if (names.has(p.name)) fail(`two projects are named "${p.name}"`);
    names.add(p.name);
    const folder = typeof p.folder === "string" ? expandHome(p.folder) : "";
    if (!isAbsolute(folder)) fail(`project "${p.name}" needs a "folder" starting with / or ~`);
    const agent = p.agent ?? "claude";
    if (agent !== "claude" && agent !== "pi") fail(`project "${p.name}": "agent" must be "claude" or "pi"`);
    return { name: p.name, folder: resolve(folder), agent, ...(p.exact ? { exact: true } : {}) };
  });
  return { recentPerProject: count("recentPerProject", 10), days: count("days", 14), projects };
}

export function saveConfig(path: string, c: Config): void {
  mkdirSync(dirname(path), { recursive: true });
  const out = { ...c, projects: c.projects.map((p) => ({ ...p, folder: shortenHome(p.folder) })) };
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(out, null, 2) + "\n");
  renameSync(tmp, path);
}
