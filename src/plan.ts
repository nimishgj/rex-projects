import { type Project, RESERVED } from "./config.ts";
import type { Conversation } from "./conversations.ts";
import { isPinned, keyOf, type Snapshot, type Tab } from "./live.ts";
import { isHidden, projectFor } from "./projects.ts";

/** `sessionId` is set when the project already has a Rex session. */
export type Step =
  | { do: "session"; project: string }
  | { do: "name"; sessionId: string; from: string; project: string }
  | { do: "move"; tab: Tab; project: string; sessionId?: string }
  | { do: "create"; project: string; sessionId?: string; conversation: Conversation }
  | { do: "label"; tab: Tab; label: string }
  | { do: "close"; tab: Tab }
  | { do: "removeIfEmpty"; sessionId: string; label: string };

const cut = (s: string) => [...s].slice(0, 128).join("").trimEnd(); // Rex trims labels too

export function tabLabel(open: boolean, title: string): string {
  return cut(`${open ? "●" : "○"} ${title}`);
}

/** The Rex session of each project: by name, else the one holding most of its tabs. */
export function projectSessions(s: Snapshot, recent: Map<string, Conversation[]>, projects: Project[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of projects) {
    const named = s.sessions.find((x) => x.label === p.name);
    if (named) out.set(p.name, named.id);
  }
  const claimed = new Set(out.values());
  for (const p of projects) {
    if (out.has(p.name)) continue;
    const keys = new Set((recent.get(p.folder) ?? []).map((c) => c.key));
    const count = new Map<string, number>();
    for (const t of s.tabs)
      if (t.sessionLabel !== RESERVED && !claimed.has(t.sessionId) && t.blocks.some((b) => keys.has(keyOf(b.label) ?? "")))
        count.set(t.sessionId, (count.get(t.sessionId) ?? 0) + 1);
    const best = [...count].sort((a, b) => b[1] - a[1])[0];
    if (best) {
      out.set(p.name, best[0]);
      claimed.add(best[0]);
    }
  }
  return out;
}

function keptProject(tab: Tab, projects: Project[]): Project | undefined {
  return tab.blocks.some((b) => isPinned(b.label)) ? projects.find((p) => p.name === tab.sessionLabel) : undefined;
}

/** Conversations in pinned tabs, with the project each stays in. */
export function keptIn(s: Snapshot, projects: Project[]): Map<string, Project> {
  const out = new Map<string, Project>();
  for (const t of s.tabs) {
    const project = keptProject(t, projects);
    if (project) for (const key of [...t.blocks.map((b) => keyOf(b.label)), ...t.running.map((r) => r.key)]) if (key) out.set(key, project);
  }
  return out;
}

export function planSync(s: Snapshot, recent: Map<string, Conversation[]>, projects: Project[], home: string): Step[] {
  const sessions = projectSessions(s, recent, projects);
  const wanted = new Map<string, { project: Project; conversation: Conversation }>();
  for (const project of projects) for (const conversation of recent.get(project.folder) ?? []) wanted.set(conversation.key, { project, conversation });

  const present = new Set(s.tabs.flatMap((t) => t.running.map((r) => r.key)));
  const steps: Step[] = [], closes: Step[] = [];
  const needed = new Set<string>(); // projects that need a new session
  const left = new Map<string, number>(); // tabs remaining per session
  for (const t of s.tabs) left.set(t.sessionId, (left.get(t.sessionId) ?? 0) + 1);
  const leave = (t: Tab) => left.set(t.sessionId, left.get(t.sessionId)! - 1);

  const place = (tab: Tab, project: Project) => {
    const sessionId = sessions.get(project.name);
    if (sessionId === tab.sessionId) return;
    if (!sessionId) needed.add(project.name);
    steps.push({ do: "move", tab, project: project.name, sessionId });
    leave(tab);
  };
  const relabel = (tab: Tab, label: string) => {
    if (label !== tab.label) steps.push({ do: "label", tab, label });
  };

  for (const tab of s.tabs) {
    if (tab.sessionLabel === RESERVED) continue;
    const own = tab.blocks.map((b) => keyOf(b.label)).find(Boolean);
    const first = tab.running[0];
    if (first) {
      const project = keptProject(tab, projects) ?? (isHidden(first.folder) ? undefined : projectFor(first.folder, projects, home));
      if (!project) continue;
      place(tab, project);
      const title = first.title ?? wanted.get(first.key)?.conversation.title ?? "untitled";
      // The last two forms are Rex's default name and the longer one rp used at first.
      if (own || /^(Window [0-9a-f]{8}$|● (claude|pi) · )/.test(tab.label)) relabel(tab, tabLabel(true, title));
      else if (!tab.label.startsWith("● ")) relabel(tab, cut("● " + tab.label));
    } else if (!own) {
      if (tab.label.startsWith("● ")) relabel(tab, tab.label.slice(2));
    } else {
      const want = wanted.get(own);
      const dead = tab.blocks.some((b) => b.exited);
      if (want && !dead && !present.has(own)) {
        present.add(own);
        place(tab, want.project);
        relabel(tab, tabLabel(false, want.conversation.title));
      } else if (tab.blocks.length === 1) {
        closes.push({ do: "close", tab });
        leave(tab);
      }
    }
  }
  for (const { project, conversation } of wanted.values()) {
    if (present.has(conversation.key)) continue;
    const sessionId = sessions.get(project.name);
    if (!sessionId) needed.add(project.name);
    else left.set(sessionId, (left.get(sessionId) ?? 0) + 1);
    steps.push({ do: "create", project: project.name, sessionId, conversation });
  }
  for (const step of steps) if (step.do === "move" && step.sessionId) left.set(step.sessionId, (left.get(step.sessionId) ?? 0) + 1);
  const touched = new Set([...steps, ...closes].flatMap((x) => (x.do === "move" || x.do === "close" ? [x.tab.sessionId] : [])));
  return [
    // Agents sometimes rename the session they run in; the project's name wins.
    ...[...sessions].flatMap(([project, sessionId]): Step[] => {
      const from = s.sessions.find((x) => x.id === sessionId)!.label;
      return from === project ? [] : [{ do: "name", sessionId, from, project }];
    }),
    ...[...needed].map((project): Step => ({ do: "session", project })),
    ...steps,
    ...closes,
    ...s.sessions.filter((x) => touched.has(x.id) && left.get(x.id) === 0).map((x): Step => ({ do: "removeIfEmpty", sessionId: x.id, label: x.label })),
  ];
}

/** Tabs left where they are because their agent runs in a temporary folder. */
export function skippedTabs(s: Snapshot): Tab[] {
  return s.tabs.filter((t) => t.sessionLabel !== RESERVED && t.running[0] && isHidden(t.running[0].folder));
}
