import { homedir } from "node:os";
import { basename } from "node:path";
import { conversationOfPid } from "./agents.ts";
import type { Agent } from "./config.ts";
import { cleanTitle } from "./conversations.ts";
import { blockProcess, rexJson } from "./rex.ts";

export type Running = { key: string; agent: Agent; folder: string; title?: string };
export type Tab = {
  sessionId: string;
  sessionLabel: string;
  windowId: string;
  label: string;
  blocks: { id: string; label: string; exited: boolean }[];
  running: Running[];
};
export type Snapshot = { sessions: { id: string; label: string }[]; tabs: Tab[] };

/** The conversation key in a block label we wrote: `rp:claude:<id>` or `rp:claude:<id>#pinned`. */
export function keyOf(blockLabel: string): string | undefined {
  return /^rp:((claude|pi):.+?)(#pinned)?$/.exec(blockLabel)?.[1];
}
/** Pinned tabs stay in the project they were started from, whatever folder their agent runs in. */
export const blockLabel = (key: string, pinned: boolean) => `rp:${key}${pinned ? "#pinned" : ""}`;
export const isPinned = (blockLabel: string) => blockLabel.startsWith("rp:") && blockLabel.endsWith("#pinned");

const program = (p: any) => basename(String(p?.argv0 || p?.name || "")).replace(/^-/, "");

/** True while one of our tabs shows its prompt. Rex reports the sh script as macOS `login`, which started it. */
export function atPrompt(process: any): boolean {
  return !process?.foreground || ["login", "sh", "bash", "dash"].includes(program(process.foreground));
}

/** True when one of our tabs is done: its script ended, or a Rex restart replaced it with a plain login shell. */
export function hasEnded(process: any): boolean {
  const front = process?.foreground;
  return process?.last_exit != null || (String(front?.argv0 ?? "").startsWith("-") && /sh$/.test(program(front)));
}

function runningIn(process: any, block: { id: string; label: string }, home: string): Running | undefined {
  const own = keyOf(block.label);
  const found = [process.foreground, ...(process.ancestors ?? [])].find((p) => ["claude", "pi"].includes(program(p)));
  if (found) {
    const agent = program(found) as Agent;
    const c = conversationOfPid(agent, found.pid, home);
    const title = c?.title ? cleanTitle(c.title) : undefined;
    return { key: c ? `${agent}:${c.id}` : (own ?? `${agent}:unknown:${block.id}`), agent, folder: found.cwd ?? "", ...(title ? { title } : {}) };
  }
  if (own && !atPrompt(process)) return { key: own, agent: own.split(":")[0] as Agent, folder: process.foreground.cwd ?? "" };
}

export function snapshot(home = homedir()): Snapshot {
  const sessions = rexJson(["ls"]).sessions.map((s: any) => ({ id: s.session_id, label: s.label }));
  const tabs: Tab[] = [];
  for (const s of sessions) {
    let windows: any[];
    try {
      windows = rexJson(["session", "inspect", s.id]).windows ?? [];
    } catch {
      continue; // closed since the list was read
    }
    for (const w of windows) {
      const tab: Tab = { sessionId: s.id, sessionLabel: s.label, windowId: w.window_id, label: w.label, blocks: [], running: [] };
      for (const b of (w.layers ?? []).flatMap((l: any) => l.blocks ?? [])) {
        const block = { id: b.block_id, label: b.label ?? "", exited: false };
        try {
          const p = blockProcess(s.id, block.id);
          block.exited = keyOf(block.label) ? hasEnded(p) : p.last_exit != null;
          const r = block.exited ? undefined : runningIn(p, block, home);
          if (r) tab.running.push(r);
        } catch {
          // not a terminal, or just closed
        }
        tab.blocks.push(block);
      }
      tabs.push(tab);
    }
  }
  return { sessions, tabs };
}
