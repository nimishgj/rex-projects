# rex-projects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `rp` fills Rex's sidebar with one Rex session per project and one tab per Claude or pi conversation, loaded only when opened.

**Architecture:** Pure functions turn (saved conversations, live Rex snapshot, config) into a list of steps; a thin layer runs those steps through the `rex` CLI. There is no state file: each tab we create carries its conversation in its Rex block label. Unloaded tabs run a small `sh` script, so no Node process waits in them.

**Tech Stack:** Node 25 running TypeScript directly, `node:test`, POSIX sh, Rex CLI 1.0.2, Rex Lua config.

**Spec:** `docs/superpowers/specs/2026-12-16-rex-projects-design.md`

## Global Constraints

- No dependencies. `"type": "module"`, `"engines": {"node": ">=23.6"}`, erasable TypeScript only. Tests: `node --test`.
- Never stop a running agent, open a second copy of a running conversation, or write under `~/.claude` or `~/.pi`.
- The Rex session labelled `fleet` is never changed.
- Defaults: `recentPerProject` 10, `days` 14. Config: `~/.config/rex-projects/config.json`.
- Tab labels: `○ claude · Title`, `● claude · Title` (same for `pi`), at most 128 characters.
- Block labels: `rp:<agent>:<conversation id>`.
- Every `rex block call` passes both `-s` and `-b` (a block in another session is not found without `-s`).
- Tests never touch the real Rex layout. Live checks use a session labelled `rp-test` and destroy only that one.
- Commit messages have no Co-Authored-By line.

## Review Focus

1. Claude's `/clear` changes the conversation inside an open tab: after quitting, the tab must offer the latest conversation, not the old one. (Task 4)
2. The same conversation is running in two tabs (true today for `0a873d1d…`): both move, neither closes, no third tab appears. (Task 3)
3. A project folder was deleted: no tab or config entry is created for it, and opening one from the list says the folder is gone. (Tasks 2, 4)
4. `config.json` is not valid JSON: `rp` stops with the file path and parse error, and does not overwrite it. (Task 1)
5. A tab step fails halfway, such as a tab closed during sync: the rest still run, the failure is printed, and the exit code is 1. (Task 3)

## Files

| File | Responsibility |
| --- | --- |
| `src/config.ts` | Read, validate and extend the config |
| `src/projects.ts` | Map a folder to a project, name new projects |
| `src/conversations.ts` | Read saved Claude and pi conversations |
| `src/rex.ts` | The only file that runs `rex` |
| `src/live.ts` | Snapshot of Rex tabs and the agents in them |
| `src/plan.ts` | Pure: snapshot + conversations + projects → steps |
| `src/apply.ts` | Run or print the steps |
| `src/open.ts` | Run one agent inside its tab |
| `bin/rp-tab` | sh prompt shown in an unloaded tab |
| `bin/rp.ts` | Command parsing |
| `src/install.ts`, `lua/rex-projects.lua` | Shortcut, palette list, setup |

---

### Task 1: Config and projects

**Files:** Create `package.json`, `.gitignore`, `src/config.ts`, `src/projects.ts`. Test `test/projects.test.ts`, `test/config.test.ts`.

**Interfaces — Produces:**
- `type Agent = "claude" | "pi"`
- `type Project = { name: string; folder: string; agent: Agent }` (folder absolute in memory, `~` form on disk)
- `type Config = { recentPerProject: number; days: number; projects: Project[] }`
- `loadConfig(path: string): Config` — defaults when missing, throws on bad JSON or a bad field
- `saveConfig(path: string, c: Config): void` — temporary file, then rename
- `projectFor(folder: string, projects: Project[], home: string): Project | undefined`
- `addProjects(folders: string[], projects: Project[], home: string): Project[]` — existing entries first and unchanged
- `isHidden(folder: string): boolean` — `/tmp`, `/private/tmp`, `/var/folders`, `/private/var/folders` and below

- [ ] **Step 1:** `git init`; write the failing tests:
  - `projectFor`: with `/h/w/base14` and `/h/w/base14/apps/capo` configured, `/h/w/base14/apps/capo/ui` → capo, `/h/w/base14/docs` → base14, `/h/w/base14-infra` → `undefined`.
  - `projectFor`: entries for `/h` and `/h/github` match only those exact folders.
  - `addProjects`: `/h/a/api` and `/h/b/api` → names `a/api` and `b/api`; a new folder clashing with an existing entry named `api` leaves the existing name alone.
  - `addProjects` twice with the same folders returns an equal result. New entries get `agent: "claude"`.
  - `isHidden("/private/tmp/x")` true, `isHidden("/h/tmp")` false.
  - `loadConfig` on `{bad` throws a message containing the path, and the file's bytes are unchanged.
  - `saveConfig` then `loadConfig` round-trips, with `~/` on disk.
- [ ] **Step 2:** `node --test` → fails, modules not found.
- [ ] **Step 3:** Implement the signatures above.
- [ ] **Step 4:** `node --test` → all pass. Commit `feat: project config and folder grouping`.

### Task 2: Read saved conversations

**Files:** Create `src/conversations.ts`. Test `test/conversations.test.ts` with fixtures written to a temporary folder.

**Interfaces — Produces:**
- `type Conversation = { key: string; agent: Agent; id: string; title: string; folder: string; file: string; modified: number }`, where `key` is `<agent>:<id>`
- `readConversations(o: { claudeDir: string; piDir: string; since?: number }): Conversation[]` — newest first
- `pickRecent(cs: Conversation[], c: Config, home: string, now: number): Map<string, Conversation[]>` — by project folder

Read only the first and last 256 KB of each file, ignoring cut-off lines, which makes the spec's cache unnecessary. `since` skips by modified time before opening. Claude files are `<claudeDir>/*/*.jsonl`: id is the file name, folder is the first `cwd`. pi files are `<piDir>/*/*.jsonl`: id and folder come from the `session` line. Titles: last `ai-title.aiTitle` or `session_info.name`, else the first real user message as one line, cut to 60 characters.

- [ ] **Step 1:** Failing tests:
  - Claude `ai-title` wins over the first message; without one, the first message is used.
  - User entries that are `isMeta`, tool results, or start with `<` are not used as a title.
  - A Claude file with `entrypoint: "sdk-ts"`, or no user message, is left out.
  - pi `session_info` name wins; message content works as a string and as `[{type:"text",text}]`.
  - A malformed line and a file over 512 KB with its title on the last line both read correctly.
  - `pickRecent`: 12 conversations in a project → the newest 10; one 15 days old → none; hidden and missing folders → none.
- [ ] **Step 2:** `node --test` → new tests fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Tests pass. Also run it read-only on the real folders and confirm it finishes in under 3 seconds with plausible counts. Commit `feat: read saved Claude and pi conversations`.

### Task 3: Snapshot, plan and apply

**Files:** Create `src/rex.ts`, `src/live.ts`, `src/plan.ts`, `src/apply.ts`, `bin/rp.ts`. Test `test/plan.test.ts`, `test/live.test.ts`, `test/apply.test.ts`.

**Interfaces — Consumes:** Tasks 1 and 2. **Produces:**
- `rex(args: string[]): string`, `rexJson(args: string[]): any`, `api(method: string, args: object, session?: string): any`; the binary is `$RP_REX`, else `rex` on PATH
- `type Tab = { sessionId: string; sessionLabel: string; windowId: string; label: string; blocks: { id: string; label: string; exited: boolean }[]; running: { key: string; agent: Agent; folder: string; title?: string }[] }`
- `type Snapshot = { sessions: { id: string; label: string }[]; tabs: Tab[] }`
- `snapshot(): Snapshot`
- `type Step =`
  `| { do: "session"; project: string }`
  `| { do: "move"; tab: Tab; project: string }`
  `| { do: "create"; project: string; conversation: Conversation }`
  `| { do: "label"; tab: Tab; label: string }`
  `| { do: "close"; tab: Tab }`
  `| { do: "removeIfEmpty"; sessionId: string; label: string }`
- `planSync(s: Snapshot, recent: Map<string, Conversation[]>, projects: Project[], home: string): Step[]`
- `describe(steps: Step[]): string`, `apply(steps: Step[]): { failed: string[] }`
- `tabLabel(open: boolean, agent: Agent, title: string): string`
- `createTab(sessionId: string, c: Conversation, start: boolean): { session_id: string; window_id: string }`

Finding what runs in a block: foreground `argv0` is `claude` or `pi`. For Claude, the id is in the chosen `program_resume_records` command after `--resume`. For pi, match the foreground pid to `pid` in `~/.pi/coms/projects/*/agents/*.json` and read the id from its `sessionFile`. An agent that can't be identified is still moved, with key `<agent>:unknown:<block id>`.

A project's Rex session is the one labelled with its name, else the one holding most of its `rp:` blocks.

- [ ] **Step 1:** Failing `planSync` tests:
  - Empty Rex, one project, two conversations → `session`, then two `create`.
  - Applying that result to the snapshot and planning again → `[]`.
  - A running agent elsewhere → `move` to its project, then `removeIfEmpty` for the session it left.
  - A tab in `fleet` → no steps. A tab with only shells → no steps. An agent in a hidden folder → no steps.
  - A tab with agents from two projects follows the first.
  - A conversation running in two tabs → two `move`, no `create`.
  - A running conversation that also has an idle `rp:` tab → that idle tab is closed.
  - A moved tab named `disk full` becomes `● disk full`; one named `Window c3f132ec` becomes `● claude · <title>`.
  - A `● disk full` tab with nothing running returns to `disk full`.
  - An idle `rp:` tab past the limit, or whose block has exited → `close`. A tab with more than one block is never closed.
- [ ] **Step 2:** Failing `live` tests from recorded `rex` JSON (Claude id found, pi id found by pid, unidentified agent kept), and `apply` tests with a fake `RP_REX` script: one failing step is reported and later steps still run; `removeIfEmpty` re-reads the session and destroys it only with 0 windows.
- [ ] **Step 3:** Implement. Sessions are created with no windows, then filled by `session.transfer_window` and `session.new_window` with `focus: false`. Before `close`, re-read the block and skip it if an agent is now running.
- [ ] **Step 4:** Wire `rp`, `rp sync`, `rp sync --dry-run` into `bin/rp.ts`. Sync saves newly found projects to the config; dry run writes nothing.
- [ ] **Step 5:** Tests pass. Run `rp sync --dry-run` for real and check every running agent is listed once per tab. Do not run a real sync. Commit `feat: plan and apply the project layout`.

### Task 4: Opening a tab

**Files:** Create `bin/rp-tab` (sh, executable), `src/open.ts`. Modify `bin/rp.ts`. Test `test/open.test.ts`, `test/rp-tab.test.ts`.

**Interfaces — Consumes:** `snapshot`, `tabLabel`, `createTab`, `Conversation`. **Produces:**
- `rp-tab [--start] KEY TITLE FOLDER` — environment `RP_NODE`, `RP_BIN`, `RP_REX` hold absolute paths
- `rp open KEY TITLE FOLDER --next FILE` — runs the agent, then writes the conversation to offer next as three lines: key, title, folder
- `agentCommand(agent: Agent, id: string, exists: boolean): string[]`

`createTab` starts `rp-tab` with `shell: "none"` in the conversation's folder. `rp-tab` prints the title, folder and `Press Enter to open`, waits with `read`, runs `rp open`, reads the three lines back, and loops. End of input exits.

Agents run as `["zsh", "-ic", 'cd -- "$RP_DIR" && claude --resume "$RP_ID"']`, with values in the environment as pi-fleet does. Variants: new Claude `claude --session-id "$RP_ID"`; pi `pi --session "$RP_ID"`; new pi `pi --session-id "$RP_ID"`. `exists` is whether the conversation's file is on disk.

While the agent runs, `rp open` checks every 3 seconds which conversation its child has, from `~/.claude/sessions/<pid>.json` or the pi agent files, and remembers the latest. It ignores SIGINT itself so Ctrl-C reaches only the agent.

- [ ] **Step 1:** Failing tests:
  - `agentCommand` returns the exact four variants.
  - `rp-tab` with a fake `RP_BIN`: Enter calls `open` with the three arguments unchanged, including a title containing quotes and `$(x)`; then it shows the prompt for the conversation in the next file; closed input exits without looping.
  - `rp open` with a fake agent whose recorded conversation changes writes the new key to the next file.
  - A missing folder prints `Folder no longer exists: <path>` and starts nothing.
  - A conversation already running in another tab starts nothing, prints that tab's Rex session and label, and tries `session.select`; a refusal, because Remote Control is off, is not an error.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement; set the tab label to ● before starting and ○ after, and update the block label when the conversation changed.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Live check in `rp-test`, with a throwaway folder: create an unloaded tab, confirm with `capture` that no agent runs, send Enter, see Claude start and the label become ●, quit, see ○, reopen. Repeat with pi. Move the tab while Claude runs and confirm the pid is unchanged. Destroy `rp-test`. Commit `feat: open conversations on demand`.

### Task 5: New agents, shortcut and setup

**Files:** Create `lua/rex-projects.lua`, `src/install.ts`, `README.md`. Modify `bin/rp.ts`. Test `test/new.test.ts`, `test/install.test.ts`.

**Interfaces — Consumes:** `createTab`, `loadConfig`, `projectFor`, `readConversations`. **Produces:**
- `rp new claude|pi [--project NAME] [--dir FOLDER] [--json]` → `{ session_id, window_id }`
- `rp menu --session ID` → JSON `{ project?: Project, projects: Project[] }`
- `rp list --json` → palette items `{ id: key, title, subtitle: folder, detail: date }`, newest first, at most 2000
- `rp show KEY --json` → `{ session_id, window_id }`: the existing tab, else a new one that starts at once
- `rp install`

`rp new` makes a UUID for the conversation, so its tab can be resumed later. Without `--project` it uses the Rex session it runs in, then the current folder. `--dir` accepts `~` and must exist.

- [ ] **Step 1:** Failing tests:
  - `--dir` changes where the agent starts but not which project's session gets the tab.
  - An unknown project or missing folder exits 1 with a message naming it.
  - `menu` returns the project for a session labelled with its name, and none for any other session.
  - `install` in a temporary home: backs up `init.lua`, adds the one `dofile` line at the end, leaves all other bytes alone, adds nothing the second time, and works when `init.lua` doesn't exist.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. `install` writes `~/.config/rex/rex-projects.lua` from the template with absolute Node, `rp.ts` and `rex` paths, links `~/.local/bin/rp`, runs `rex config check`, and restores the backup if that fails, else `rex config reload`.
- [ ] **Step 4:** Lua: action `rp_new` (`New Agent…`) bound to `ctrl+cmd+n`, with the spec's four rows and the project's own `agent` first in each pair. "Another folder" is `rex.ui.input` prefilled with the project's folder. With no current project, a `rex.ui.pick` of projects comes first. Action `rp_open` (`Open Claude or pi Session…`) lists `rp list` and is not bound to a key. Both end with `rex.client.queue("session.select", { session_id =, window_id = })`.
- [ ] **Step 5:** Tests pass; `rp install`; `rex config check` reports no problems. README covers setup, commands, config, the shortcut, and setting the toolbar layout to Left. Commit `feat: new agent shortcut, session list and setup`.

### Task 6: First real run

- [ ] **Step 1:** Show the user the full `rp sync --dry-run` output and wait for a yes.
- [ ] **Step 2:** Record every running agent's pid, run `rp sync`, and confirm every pid is still alive and in its project's session.
- [ ] **Step 3:** Run `rp sync --dry-run` again → nothing to do.
- [ ] **Step 4:** Ask the user to try Ctrl+Cmd+N, since only they can press it in the app.
