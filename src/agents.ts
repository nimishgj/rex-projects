// Which conversation a running Claude or pi process has open. Read-only.
import { execFileSync } from "node:child_process";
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
  const r = piRecords(home).find((x) => x.pid === pid);
  return r && { id: piId(r), title: r.task };
}

/** Written by pi-fleet's extension, which every pi loads. */
function piRecords(home: string): any[] {
  return list(join(home, ".pi", "coms", "projects"))
    .flatMap((project) => list(join(project, "agents")))
    .map(readJson)
    .filter((r) => r?.pid && r.sessionFile);
}
const piId = (r: any): string => basename(r.sessionFile, ".jsonl").split("_").at(-1)!;

/** Live processes that have this conversation open. */
export function pidsWith(agent: Agent, id: string, home: string): number[] {
  const pids: number[] =
    agent === "claude"
      ? list(join(home, ".claude", "sessions")).filter((f) => f.endsWith(".json")).map(readJson).filter((r) => r?.sessionId === id).map((r) => r.pid)
      : piRecords(home).filter((r) => piId(r) === id).map((r) => r.pid);
  return pids.filter((pid) => {
    try {
      // The name check rules out a process number reused since the record was written.
      return execFileSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf8" }).split(" ")[0].trim().split("/").at(-1) === agent;
    } catch {
      return false;
    }
  });
}
