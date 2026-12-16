import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { nodeBin, rex, rexBin } from "./rex.ts";

const ROOT = dirname(import.meta.dirname);
const LINE = 'dofile(os.getenv("HOME") .. "/.config/rex/rex-projects.lua") -- added by rp install';

export function install(): void {
  const dir = join(homedir(), ".config", "rex"), init = join(dir, "init.lua"), bin = join(homedir(), ".local", "bin", "rp");
  const rp = join(ROOT, "bin", "rp.ts");
  mkdirSync(dir, { recursive: true });
  const paths: Record<string, string> = { NODE: nodeBin(), RP: rp, REX: rexBin() };
  const lua = readFileSync(join(ROOT, "lua", "rex-projects.lua"), "utf8").replace(/"@([A-Z]+)@"/g, (_, k) => JSON.stringify(paths[k]));
  writeFileSync(join(dir, "rex-projects.lua"), lua);

  const before = existsSync(init) ? readFileSync(init, "utf8") : undefined;
  if (!before?.includes("/.config/rex/rex-projects.lua")) {
    if (before !== undefined) {
      const backup = `${init}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      copyFileSync(init, backup);
      console.log(`Saved your init.lua as ${backup}`);
    }
    writeFileSync(init, (before ? before.replace(/\n?$/, "\n") : "") + LINE + "\n");
    try {
      rex(["config", "check"]);
    } catch (e: any) {
      if (before === undefined) rmSync(init);
      else writeFileSync(init, before);
      throw new Error(`Rex rejected the new setup, so init.lua was put back: ${e.message}`);
    }
  }
  rex(["config", "reload"]);

  mkdirSync(dirname(bin), { recursive: true });
  const taken = lstatSync(bin, { throwIfNoEntry: false });
  if (!taken) symlinkSync(rp, bin);
  else if (!existsSync(bin) || realpathSync(bin) !== realpathSync(rp)) console.log(`${bin} already exists and was left alone. Run ${rp} instead.`);
  console.log("Ready. Run rp to fill the sidebar, or press Ctrl+Cmd+N for a new agent.");
}
