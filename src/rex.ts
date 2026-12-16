// The only file that runs the `rex` command.
import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, realpathSync } from "node:fs";
import { join } from "node:path";

function which(name: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(":").filter(Boolean)) {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return join(dir, name);
    } catch {}
  }
}

/** Absolute, because tabs and shortcuts don't have the shell's PATH. */
export const rexBin = () => process.env.RP_REX || which("rex") || "rex";

/** The running Node by its PATH name, which stays valid when Homebrew upgrades it. */
export function nodeBin(): string {
  if (process.env.RP_NODE && existsSync(process.env.RP_NODE)) return process.env.RP_NODE; // set by tabs and the shortcut
  const found = which("node");
  return found && realpathSync(found) === realpathSync(process.execPath) ? found : process.execPath;
}

export function rex(args: string[]): string {
  try {
    return execFileSync(rexBin(), args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (e: any) {
    if (e.code === "ENOENT") throw new Error("the rex command was not found");
    throw new Error(String(e.stderr || e.message).trim().replace(/^Error: /, ""));
  }
}

export function rexJson(args: string[]): any {
  return JSON.parse(rex([...args, "--json"]));
}

/** Call a server method. Methods without a result give undefined. */
export function api(method: string, args: object): any {
  const out = rex(["api", "call", method, JSON.stringify(args)]).trim();
  return out ? JSON.parse(out) : undefined;
}

export function blockProcess(sessionId: string, blockId: string): any {
  return JSON.parse(rex(["block", "call", "-s", sessionId, "-b", blockId, "process", "{}"]));
}
