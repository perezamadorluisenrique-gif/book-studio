// Runs W3C EPUBCheck (needs Java and the jar that `npm run epubcheck` downloads
// into out/). Warnings count as failures, like in scripts/epubcheck.sh.

import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const JAR = process.env.EPUBCHECK_JAR || "out/epubcheck-5.2.1/epubcheck.jar";

export const epubcheckAvailable = (): boolean => existsSync(JAR);

/** Set EPUBCHECK_REQUIRED=1 (the gate does) to make a missing jar or Java a failure instead of a skip. */
export const epubcheckRequired = (): boolean => process.env.EPUBCHECK_REQUIRED === "1";

export function epubcheck(name: string, data: Uint8Array): Promise<{ ok: boolean; log: string }> {
  const file = join(mkdtempSync(join(tmpdir(), "epubcheck-")), name);
  writeFileSync(file, data);
  return new Promise((resolve, reject) => {
    execFile("java", ["-jar", JAR, "--failonwarnings", file], { timeout: 120_000 }, (err, stdout, stderr) => {
      if (err && (err as { code?: string }).code === "ENOENT") reject(new Error("Java is not installed"));
      else resolve({ ok: !err, log: `${stdout}\n${stderr}`.split("\n").filter((l) => /^(FATAL|ERROR|WARNING|INFO)/.test(l)).join("\n") });
    });
  });
}
