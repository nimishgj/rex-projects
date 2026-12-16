---
name: rex-projects
description: Use when the user wants to start a new Claude or pi session in a project, create or add a project, or change or refresh how Claude and pi sessions are grouped in Rex's sidebar; also when they mention rp, rex-projects, Ctrl+Cmd+N, or an agent missing from the sidebar.
---

# rex-projects

`rp` groups Claude and pi sessions in Rex's sidebar. Each project is a Rex session, and each conversation is a tab:
`●` is running, `○` is not loaded and opens with Enter. The commands below are all there are. Projects have no command:
they live in `~/.config/rex-projects/config.json`.

## Quick reference

| Task | Do |
|---|---|
| New session in a project | `rp new claude --project NAME --json` (or `pi`) |
| Same, running in another folder | add `--dir FOLDER`; the tab stays in project NAME |
| New project | add it to the config, then `rp new` (below) |
| Add agents started by hand, refresh titles | `rp --dry-run`, then `rp` |
| Rename a project | change `name` in the config and run `rex session rename OLD NEW`: do both, or `rp` can create a second session |
| List projects and folders | read the config |

Always pass `--project`. Without it, `rp new` uses the project of the tab you are running in.

## New project

1. Make sure the folder exists. `rp new` refuses a missing one.
2. Read the config. If an entry already has that folder, use its name and skip step 3.
3. Add an entry to `projects`, keeping everything else. `name` must be unique and can't be `fleet`:
   ```json
   { "name": "foo", "folder": "~/github/foo", "agent": "claude", "exact": true }
   ```
   `agent` only sets which one the shortcut lists first. `"exact": true` means this folder only; leave it out to also
   collect sessions from subfolders that have no entry of their own.
4. Start its first session, which also adds the project to the sidebar:
   ```sh
   rp new claude --project foo --json
   ```

If the config doesn't exist yet, run `rp --dry-run` and then `rp` once to create it.

## An agent is missing from the sidebar

`rp` finds running agents by itself, so never quit or restart one to get it listed. Run `rp --dry-run`:

- It is listed: run `rp`. The tab moves to its project, creating the project if needed, and the agent keeps running.
- It says `left alone`: the agent runs in a temporary folder, which `rp` skips.
- It isn't mentioned: it may be outside Rex, in the `fleet` session, or already in place.

`rp` can move tabs, close unloaded ones and remove emptied Rex sessions, and it has no undo. If the dry run shows any
`move`, `close` or `remove` line the user didn't ask for, show them the list and get a yes first.

## After restarting Rex or the Mac

Rex brings back the projects and tabs by itself. Run `rp` once to turn `○` tabs, which come back as plain shells, into
tabs that open with Enter again.

## After starting a session

`--json` prints `session_id` and `window_id`. Rex may not switch the user to the new tab, so say which project it is
under. `rp new` can't pass a first prompt. The user can do the same with Ctrl+Cmd+N from a tab in the project.

If `rp` isn't found, run `./bin/rp.ts install` in the rex-projects folder.
