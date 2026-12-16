// The only file that runs the `rex` command.
import { execFileSync } from "node:child_process";

export const rexBin = () => process.env.RP_REX || "rex";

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
