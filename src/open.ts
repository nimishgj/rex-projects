// Runs one agent inside its tab.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { conversationOfPid, pidsWith } from "./agents.ts";
import { type Agent, shortenHome } from "./config.ts";
import { readConversations, stores } from "./conversations.ts";
import { snapshot } from "./live.ts";
import { tabLabel } from "./plan.ts";
import { api, rex, rexJson } from "./rex.ts";

/** Runs through an interactive zsh so the user's own `pi` and `claude` functions apply. */
export function agentCommand(agent: Agent, exists: boolean): string[] {
  const flag = agent === "claude" ? (exists ? "--resume" : "--session-id") : exists ? "--session" : "--session-id";
  // Values travel in the environment: a .zshrc can overwrite positional parameters.
  return ["zsh", "-ic", `d=$RP_DIR i=$RP_ID; unset RP_DIR RP_ID RP_NODE RP_BIN RP_REX; cd -- "$d" && ${agent} ${flag} "$i"`];
}

function isSaved(agent: Agent, id: string, home: string): boolean {
  const s = stores(home), dir = agent === "claude" ? s.claudeDir : s.piDir;
  if (!existsSync(dir)) return false;
  const match = (f: string) => (agent === "claude" ? f === `${id}.jsonl` : f.endsWith(`_${id}.jsonl`));
  return readdirSync(dir, { withFileTypes: true }).some((d) => d.isDirectory() && readdirSync(join(dir, d.name)).some(match));
}

/** A process and everything below it, nearest first. */
function family(root: number): number[] {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  const out = [root];
  for (const p of out) for (const [pid, parent] of rows) if (parent === p) out.push(pid);
  return out;
}

/** Tab and pane labels are cosmetic here; a failure must not stop the agent. */
function quietly(f: () => void): void {
  try {
    f();
  } catch {}
}

function pointToRunning(key: string, pid: number, home: string): void {
  const tab = snapshot(home).tabs.find((t) => t.running.some((r) => r.key === key));
  if (!tab) return console.log(`\n  Already running outside Rex (process ${pid}).`);
  console.log(`\n  Already running in ${tab.sessionLabel} / ${tab.label}`);
  // Works only with Remote Control on in Rex's settings.
  quietly(() => {
    const app = rexJson(["client", "ls"]).clients?.find((c: any) => c.info?.kind === "app");
    rex([...(app ? ["-C", app.client_id] : []), "do", "session.select", `session_id=${tab.sessionId}`, `window_id=${tab.windowId}`]);
  });
}

export async function open(key: string, title: string, folder: string, next: string): Promise<void> {
  const home = homedir();
  const agent = key.split(":")[0] as Agent;
  let id = key.slice(agent.length + 1);
  const offer = () => writeFileSync(next, `${agent}:${id}\n${title}\n${folder}\n`);
  offer();
  if (!existsSync(folder)) return console.log(`\n  Folder no longer exists: ${shortenHome(folder)}`);
  const [pid] = pidsWith(agent, id, home);
  if (pid) return pointToRunning(key, pid, home);

  // Asked again after the agent exits: the tab may have moved to another session meanwhile.
  const label = (isOpen: boolean) =>
    quietly(() => {
      const me = rexJson(["whoami"]);
      api("session.set_window_label", { session_id: me.session_id, window_id: me.window_id, label: tabLabel(isOpen, agent, title) });
      if (`${agent}:${id}` !== key) api("session.set_block_label", { session_id: me.session_id, block_id: me.block_id, label: `rp:${agent}:${id}` });
    });
  label(true);

  const [cmd, ...args] = agentCommand(agent, isSaved(agent, id, home));
  process.on("SIGINT", () => {}); // Ctrl-C is for the agent
  const child = spawn(cmd, args, { stdio: "inherit", env: { ...process.env, RP_DIR: folder, RP_ID: id } });
  // /clear and /resume switch conversations inside the agent; remember the latest one.
  let agentPid: number | undefined;
  const watch = setInterval(() => {
    quietly(() => {
      agentPid ??= family(child.pid!).find((p) => conversationOfPid(agent, p, home));
      if (agentPid) id = conversationOfPid(agent, agentPid, home)?.id ?? id;
    });
  }, 1000);
  await new Promise<void>((done) => {
    child.on("error", (e) => (console.error(`\n  Could not start ${agent}: ${e.message}`), done()));
    child.on("exit", () => done());
  });
  clearInterval(watch);

  const saved = readConversations(stores(home)).find((c) => c.key === `${agent}:${id}`);
  if (saved) title = saved.title;
  offer();
  label(false);
}
