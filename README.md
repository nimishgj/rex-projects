# rex-projects

Claude and pi sessions in [Rex](https://www.superlogical.com/rex)'s left sidebar, grouped by project. No TUI and no
browser: each project is a Rex session and each conversation is a tab.

```
▾ capo
    ● Fix drift check        running
    ○ Tenant config diff     not loaded; press Enter in the tab to open it
```

## Setup

```sh
./bin/rp.ts install      # adds one line to ~/.config/rex/init.lua (after a backup) and links ~/.local/bin/rp
rp --dry-run             # shows what would change
rp                       # does it; run it again any time to refresh
```

For a left sidebar, set Rex's Settings > Interface > Toolbar > Toolbar layout to Left.

`rp` moves tabs with running agents under their project without stopping them, and removes Rex sessions that end up
empty. It leaves alone the `fleet` session, plain shell tabs, and agents running in temporary folders.

## Use

- **Enter** in a ○ tab resumes that conversation. Quit the agent and the tab goes back to ○.
- **Ctrl+Cmd+N** starts a new Claude or pi in the current project's folder, or in another folder you type.
- **Open Claude or pi Session…** in Rex's command palette finds any saved conversation.
- `rp new claude|pi [--project NAME] [--dir FOLDER]` starts an agent from a shell.

**After a restart** of Rex or your Mac, Rex brings back every project and tab. Run `rp` once to repair ○ tabs, which Rex
brings back as plain shells. Claude resumes by itself if Rex's hook is installed (`rex skill setup`); pi does from
releases after 1.6.1.

If agents keep renaming your projects, run `rex skill setup --session-naming=false`. `rp` also puts the names back.

A conversation that is already running is never opened twice. The tab tells you where it is, and switches to it if
Remote Control is on in Rex's Settings > General.

## Skill for agents

`skills/rex-projects` teaches Claude and pi to start sessions and add projects for you. Link it where they look:

```sh
ln -s "$PWD/skills/rex-projects" ~/.claude/skills/rex-projects    # Claude
ln -s "$PWD/skills/rex-projects" ~/.agents/skills/rex-projects    # pi
```

## Titles

Conversations without a title of their own get a short one from Claude Haiku the next time you run `rp`. This sends
their first few messages to Claude, once each, and uses your Claude plan. Titles are kept in
`~/.cache/rex-projects/titles.json`; edit or delete entries there to change them. Tabs you named keep their names.

## Config

`~/.config/rex-projects/config.json`. `rp` adds projects it finds and never changes entries you edit.

```json
{
  "recentPerProject": 10,
  "days": 14,
  "projects": [
    { "name": "capo", "folder": "~/code/apps/capo", "agent": "claude", "exact": true }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `recentPerProject`, `days` | How many recent conversations get a tab, and from how far back |
| `name` | The Rex session's name |
| `folder` | Where new agents start |
| `agent` | `claude` or `pi`: listed first in the shortcut |
| `exact` | `true`: only this folder. Remove it to also collect subfolders that have no entry of their own |

## Develop

Node 23.6 or later, no dependencies. `npm test` never touches your real Rex layout.
