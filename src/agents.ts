// Which conversation a running Claude or pi process has open. Read-only.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Agent } from "./config.ts";

const readJson = (file: string): any => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};
const list = (dir: string): string[] => {
  try {
    return readdirSync(dir).map((f) => join(dir, f));
  } catch {
    return [];
  }
};

export function conversationOfPid(agent: Agent, pid: number, home: string): { id: string; title?: string } | undefined {
  if (agent === "claude") {
    const r = readJson(join(home, ".claude", "sessions", `${pid}.json`));
    return r?.pid === pid && r.sessionId ? { id: r.sessionId, title: r.nameSource === "derived" ? undefined : r.name } : undefined;
  }
  // Written by pi-fleet's extension, which every pi loads.
  for (const project of list(join(home, ".pi", "coms", "projects")))
    for (const file of list(join(project, "agents"))) {
      const r = readJson(file);
      if (r?.pid === pid && r.sessionFile) return { id: basename(r.sessionFile, ".jsonl").split("_").at(-1)!, title: r.task };
    }
}
