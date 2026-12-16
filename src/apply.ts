import { dirname, join } from "node:path";
import type { Conversation } from "./conversations.ts";
import { atPrompt, blockLabel, hasEnded, type Tab } from "./live.ts";
import { type Step, tabLabel } from "./plan.ts";
import { api, blockProcess, nodeBin, rex, rexBin, rexJson } from "./rex.ts";

const BIN = join(dirname(import.meta.dirname), "bin");

/** Add a tab for a conversation. With `start`, its agent starts at once and the tab takes focus. */
export function createTab(sessionId: string, c: Conversation, start: boolean, pinned = false): { session_id: string; window_id: string } {
  const r = api("session.new_window", {
    session_id: sessionId,
    window_label: tabLabel(start, c.title),
    focus: start,
    layout: {
      block: {
        flavor: "com.superlogical.terminal.shell",
        label: blockLabel(c.key, pinned),
        options: {
          shell: "none",
          command: [join(BIN, "rp-tab"), ...(start ? ["--start"] : []), c.key, c.title, c.folder],
          cwd: c.folder,
          env: { RP_NODE: nodeBin(), RP_BIN: join(BIN, "rp.ts"), RP_REX: rexBin(), ...(pinned ? { RP_PINNED: "1" } : {}) },
        },
      },
    },
  });
  return { session_id: sessionId, window_id: r?.window_id };
}

function line(s: Step): string {
  switch (s.do) {
    case "session": return `new session  ${s.project}`;
    case "name": return `rename       session ${s.from}  →  ${s.project}`;
    case "move": return `move         ${s.tab.sessionLabel} / ${s.tab.label}  →  ${s.project}`;
    case "create": return `add          ${s.project} / ${tabLabel(false, s.conversation.title)}`;
    case "label": return `rename       ${s.tab.label}  →  ${s.label}`;
    case "close": return `close        ${s.tab.sessionLabel} / ${s.tab.label}  (not loaded)`;
    case "removeIfEmpty": return `remove       empty session ${s.label}`;
  }
}

export function describe(steps: Step[]): string {
  return steps.length ? steps.map(line).join("\n") : "Nothing to do.";
}

export function apply(steps: Step[]): { failed: string[] } {
  const made = new Map<string, string>(); // project → new session
  const moved = new Map<Tab, string>(); // tab → session it is in now
  const failed: string[] = [];
  const target = (s: { project: string; sessionId?: string }): string => {
    const id = s.sessionId ?? made.get(s.project);
    if (!id) throw new Error(`no Rex session for ${s.project}`);
    return id;
  };
  for (const s of steps) {
    try {
      if (s.do === "session") made.set(s.project, api("session.create", { label: s.project }).session_id);
      else if (s.do === "name") api("session.set_label", { session_id: s.sessionId, label: s.project });
      else if (s.do === "create") createTab(target(s), s.conversation, false);
      else if (s.do === "move") {
        const to = target(s);
        api("session.transfer_window", { session_id: s.tab.sessionId, window_id: s.tab.windowId, to_session_id: to });
        moved.set(s.tab, to);
      } else if (s.do === "label") {
        api("session.set_window_label", { session_id: moved.get(s.tab) ?? s.tab.sessionId, window_id: s.tab.windowId, label: s.label });
      } else if (s.do === "close") {
        const now = rexJson(["session", "inspect", s.tab.sessionId]).windows?.find((w: any) => w.window_id === s.tab.windowId);
        const panes = (now?.layers ?? []).flatMap((l: any) => l.blocks ?? []);
        if (panes.length !== 1 || panes[0].block_id !== s.tab.blocks[0].id) continue; // split or gone since the plan
        const p = blockProcess(s.tab.sessionId, s.tab.blocks[0].id);
        if (hasEnded(p) || atPrompt(p)) api("session.close_window", { session_id: s.tab.sessionId, window_id: s.tab.windowId });
      } else {
        // Programs can also run detached from every tab, and killing the session would end them.
        const tabs = rexJson(["session", "inspect", s.sessionId]).windows ?? [];
        const programs = api("session.list_blocks", { session_id: s.sessionId })?.blocks ?? [];
        if (!tabs.length && !programs.length) rex(["session", "kill", s.sessionId]);
      }
    } catch (e: any) {
      if (s.do === "removeIfEmpty" && /session.*not found/.test(e.message)) continue; // Rex removed it first
      failed.push(`${line(s)}: ${e.message}`);
    }
  }
  return { failed };
}
