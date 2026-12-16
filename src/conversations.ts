import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { Agent, Config, Project } from "./config.ts";
import { isHidden, projectFor } from "./projects.ts";

/** `opening` holds the first few messages, only when the conversation has no title of its own. */
export type Conversation = { key: string; agent: Agent; id: string; title: string; folder: string; file: string; modified: number; opening?: string };

export const stores = (home = homedir()) => ({ claudeDir: join(home, ".claude", "projects"), piDir: join(home, ".pi", "agent", "sessions") });
const CHUNK = 256 * 1024;

/** Parsed lines from the start and end of a file. These files can be hundreds of MB. */
function edges(file: string): any[] {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const part = (from: number, length: number) => {
      const b = Buffer.alloc(length);
      return b.toString("utf8", 0, readSync(fd, b, 0, length, from));
    };
    const text = size <= 2 * CHUNK ? part(0, size) : part(0, CHUNK) + "\n" + part(size - CHUNK, CHUNK);
    return text.split("\n").flatMap((line) => {
      try {
        const v = JSON.parse(line);
        return v && typeof v === "object" ? [v] : [];
      } catch {
        return []; // blank, cut off, or still being written
      }
    });
  } finally {
    closeSync(fd);
  }
}

const oneLine = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ").trim();

export function cleanTitle(text: string): string {
  return [...oneLine(text)].slice(0, 60).join("").trimEnd();
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((p) => p?.type === "text").map((p) => p.text).join(" ");
}

function firstMessages(lines: any[]): string[] {
  const out: string[] = [];
  let notice = "";
  for (const l of lines) {
    if (l.isMeta || l.message?.role !== "user") continue;
    const text = oneLine(messageText(l.message.content)).slice(0, 600);
    if (!text || text.startsWith("<")) continue;
    if (!text.startsWith("The conversation history before this point was compacted")) out.push(text);
    else notice ||= text;
    if (out.length === 3) break;
  }
  return out.length || !notice ? out : [notice];
}

function parse(agent: Agent, file: string, modified: number): Conversation | undefined {
  const lines = edges(file);
  let id: string | undefined, folder: string | undefined, name: string | undefined;
  if (agent === "claude") {
    // pi's Claude bridge copies its conversations here: they start as "cli" and end as "sdk-ts".
    if ((lines.findLast((l) => l.entrypoint)?.entrypoint ?? "cli") !== "cli") return;
    id = basename(file, ".jsonl");
    folder = lines.find((l) => l.cwd)?.cwd;
    name = lines.findLast((l) => l.type === "ai-title" && l.aiTitle)?.aiTitle;
  } else {
    const head = lines.find((l) => l.type === "session");
    id = head?.id;
    folder = head?.cwd;
    name = lines.findLast((l) => l.type === "session_info" && l.name)?.name;
  }
  const own = cleanTitle(name ?? "");
  const opening = own ? [] : firstMessages(lines);
  const title = own || cleanTitle(opening[0] ?? "");
  if (!id || !folder || !title) return;
  return { key: `${agent}:${id}`, agent, id, title, folder, file, modified, ...(own ? {} : { opening: opening.join("\n") }) };
}

export function readConversations(o: { claudeDir: string; piDir: string; since?: number }): Conversation[] {
  const out: Conversation[] = [];
  for (const [agent, dir] of [["claude", o.claudeDir], ["pi", o.piDir]] as const) {
    if (!existsSync(dir)) continue;
    for (const sub of readdirSync(dir, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue;
      for (const f of readdirSync(join(dir, sub.name))) {
        if (!f.endsWith(".jsonl")) continue;
        const file = join(dir, sub.name, f);
        try {
          const modified = statSync(file).mtimeMs;
          if (o.since && modified < o.since) continue;
          const c = parse(agent, file, modified);
          if (c) out.push(c);
        } catch {
          // removed or unreadable while we were reading
        }
      }
    }
  }
  return out.sort((a, b) => b.modified - a.modified);
}

/** The newest conversations of each project, by project folder. `kept` overrides the project of some. */
export function pickRecent(cs: Conversation[], c: Config, home: string, now: number, kept = new Map<string, Project>()): Map<string, Conversation[]> {
  const out = new Map<string, Conversation[]>();
  for (const x of cs) {
    if (x.modified < now - c.days * 86_400_000 || isHidden(x.folder) || !existsSync(x.folder)) continue;
    const p = kept.get(x.key) ?? projectFor(x.folder, c.projects, home);
    if (!p) continue;
    const list = out.get(p.folder) ?? [];
    if (list.length < c.recentPerProject) out.set(p.folder, [...list, x]);
  }
  return out;
}
