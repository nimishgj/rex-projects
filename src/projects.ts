import { join } from "node:path";
import { type Project, RESERVED } from "./config.ts";

const within = (folder: string, root: string) => folder === root || folder.startsWith(root === "/" ? "/" : root + "/");

export function isHidden(folder: string): boolean {
  return ["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"].some((r) => within(folder, r));
}

/** The deepest project holding `folder`. Home and ~/github never hold their subfolders. */
export function projectFor(folder: string, projects: Project[], home: string): Project | undefined {
  const broad = new Set(["/", home, join(home, "github")]);
  let best: Project | undefined;
  for (const p of projects) {
    const holds = p.exact || broad.has(p.folder) ? folder === p.folder : within(folder, p.folder);
    if (holds && (!best || p.folder.length > best.folder.length)) best = p;
  }
  return best;
}

/** Existing projects unchanged, followed by one for each folder none of them holds. */
export function addProjects(folders: string[], projects: Project[], home: string): Project[] {
  const fresh = [...new Set(folders)].filter((f) => !projectFor(f, projects, home));
  const taken = new Set([RESERVED, ...projects.map((p) => p.name)]);
  const name = (folder: string, parts: number) => folder.split("/").filter(Boolean).slice(-parts).join("/") || "/";
  const added = fresh.map((folder): Project => {
    const depth = folder.split("/").filter(Boolean).length;
    let parts = 1;
    while (parts < depth && (taken.has(name(folder, parts)) || fresh.some((o) => o !== folder && name(o, parts) === name(folder, parts)))) parts++;
    return { name: name(folder, parts), folder, agent: "claude", exact: true };
  });
  return [...projects, ...added];
}
