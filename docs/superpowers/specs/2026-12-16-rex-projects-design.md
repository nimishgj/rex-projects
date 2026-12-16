# rex-projects: Claude and pi sessions grouped by project in Rex

Status: approved 2026-12-16

## Intent

Browse and open every Claude and pi session from the left sidebar of Rex, grouped by project, like the
Claude web sidebar. Sessions being worked on are live. The rest are listed but not loaded.

Goals
- One Rex session per project, with one tab per Claude or pi session.
- Unopened sessions cost almost nothing until opened.
- Each project has a configured folder, and a shortcut starts a new Claude or pi there or in another folder.

Non-goals: a browser UI, a TUI, remote machines, replacing pi-fleet.

Must never: stop a running agent, lose a conversation, open a second copy of a running conversation,
or write to Claude's or pi's session files.

## Approaches

1. **Rex's own sidebar, with recent sessions as unloaded tabs (chosen).** Looks closest to Claude web and
   needs no custom UI. Costs one tiny waiting process per unloaded tab.
2. Rex's own sidebar with only running sessions. Lighter, but history can't be browsed in the sidebar.
3. A sidebar drawn in a pane. Ruled out: it is a TUI, which the user does not want.

## Behaviour

`rp` (or `rp sync`) builds or refreshes the layout. Running it again adds what is new and creates no duplicates.
`rp sync --dry-run` prints what would be created or moved and changes nothing.

**Which sessions appear.** Everything running, plus up to 10 recent sessions per project from the last 14 days.
Temporary folders and sessions started by other programs (Claude `entrypoint` other than `cli`) are hidden.
Older sessions open from a searchable list in Rex's command palette.

**Tabs.** `○ Title` is not loaded; `● Title` is running. Rex has no way to gray out a tab,
so the dot carries that meaning. The user was told this.
- Not loaded: a prompt with the title, the folder, and "Press Enter to open".
- Enter: resumes that conversation in the folder it was recorded in, and the dot becomes ●.
- Quitting the agent: the tab returns to ○ and stays.
- If the conversation is already running elsewhere, Enter never opens a second copy. It says where the
  conversation is running, and switches to it if Rex's Remote Control setting is on.

**Running agents.** Their tabs move to their project's session with `session.transfer_window`, which keeps the
program running. The whole tab moves, including other panes in it. A tab with agents from different projects
follows its first agent. Task sessions left with no tabs are removed. The `fleet` session is never touched.

**Projects and config.** `~/.config/rex-projects/config.json`:

    {
      "recentPerProject": 10,
      "days": 14,
      "projects": [
        { "name": "capo", "folder": "~/github/.../apps/capo", "agent": "claude" }
      ]
    }

- `rp sync` adds an entry for each new project it finds, and never changes entries that already exist.
- A session belongs to the project with the deepest configured folder that contains the session's folder.
  If none contains it, its own folder becomes a new project. `~` and `~/github` only match exactly, so they
  don't absorb everything beneath them.
- `name` is the Rex session's name, `folder` is where new agents start, `agent` is listed first in the shortcut.
- Two folders with the same last part get their parent folder added to the name.

**New agent shortcut.** Ctrl+Cmd+N opens Rex's command palette with:

    Claude in capo              ~/github/.../apps/capo
    pi in capo                  ~/github/.../apps/capo
    Claude in another folder…
    pi in another folder…

The project is the one whose Rex session is in view. Outside a project session, it asks for the project first.
"Another folder" starts from the project's folder for editing, and applies to that one agent only. The new tab
stays in the current project. `rp new claude|pi [--project NAME] [--dir FOLDER]` does the same from a shell.

## Builder's calls

- TypeScript run directly by Node, no dependencies, as in pi-fleet.
- The shortcut and the older-sessions list are Rex custom actions in a separate Lua file. `rp install` adds one
  line to `~/.config/rex/init.lua` to load it, after saving a backup.
- Agents start through an interactive zsh, so the user's `pi` shell function and its settings still apply.
- Titles: Claude's title or pi's session name, otherwise 2 to 5 words from Claude Haiku, written once and cached
  (approved by the user after the first run). If that fails, the first message, shortened.
- Session files total about 2 GB, so only the start and end of each file are read.
- Unloaded tabs that fall outside the limits are closed by the next sync. Their conversations stay in the searchable list.
- A moved tab the user named keeps its name, with ● in front.

## Checks before calling it done

- Automated tests for grouping, naming, limits, hiding, and repeat runs.
- In a throwaway Rex session: open, quit, reopen, and move a tab while its program keeps running.
- The first real run shows the dry-run list to the user and waits for a yes before moving any tab.
