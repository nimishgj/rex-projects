#!/usr/bin/env node
import { parseArgs } from "node:util";
import { list, menu, newAgent, show, sync } from "../src/commands.ts";
import { install } from "../src/install.ts";
import { open } from "../src/open.ts";

const USAGE = `Usage:
  rp [sync] [--dry-run]                              Put every Claude and pi session under its project in Rex
  rp new claude|pi [--project NAME] [--dir FOLDER]   Start an agent in a project
  rp install                                         Set up the rp command and the Ctrl+Cmd+N shortcut`;

const json = (v: unknown) => console.log(JSON.stringify(v));

async function main(): Promise<void> {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" },
      project: { type: "string" }, dir: { type: "string" }, session: { type: "string" }, next: { type: "string" },
    },
  });
  const [command = "sync", ...args] = positionals;
  if (o.help || command === "help") return console.log(USAGE);
  if (command === "sync") {
    if (!sync(!!o["dry-run"])) process.exitCode = 1;
  } else if (command === "new") {
    const place = newAgent(args[0] ?? "", o);
    if (o.json) json(place);
  } else if (command === "install") install();
  // The rest are called by the shortcut and by rp-tab.
  else if (command === "menu") json(menu(o.session));
  else if (command === "list") json(list());
  else if (command === "show") json(show(args[0] ?? ""));
  else if (command === "open" && o.next) await open(args[0], args[1], args[2], o.next);
  else throw new Error(`unknown command "${command}"\n${USAGE}`);
}

main().catch((e) => {
  console.error(`rp: ${e.message}`);
  process.exitCode = 1;
});
