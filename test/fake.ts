// A stand-in for the rex CLI: logs each call and answers from a JSON file.
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Answers are keyed by a substring of the joined arguments; first match wins. {fail:"msg"} exits 1. */
export function fakeRex(answers: [string, unknown][]) {
  const dir = mkdtempSync(join(tmpdir(), "rp-rex-"));
  const bin = join(dir, "rex"), log = join(dir, "log");
  writeFileSync(join(dir, "answers.json"), JSON.stringify(answers));
  writeFileSync(bin, `#!${process.execPath}
const fs=require("fs");const a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(a)+"\\n");
const hit=JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, "answers.json"))},"utf8")).find(([k])=>a.join(" ").includes(k));
if(hit&&hit[1]&&hit[1].fail){console.error("Error: "+hit[1].fail);process.exit(1)}
console.log(JSON.stringify(hit?hit[1]:{}));
`);
  chmodSync(bin, 0o755);
  process.env.RP_REX = bin;
  return { bin, calls: (): string[][] => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []) };
}
