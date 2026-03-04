import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test(
  "review-count script returns a positive integer",
  { timeout: 120_000 },
  () => {
    const result = spawnSync(
      process.execPath,
      ["scripts/review-count.js", "--timeout-ms", "45000", "--retries", "2"],
      {
        encoding: "utf8"
      }
    );

    const stdout = result.stdout.trim();
    const stderr = result.stderr.trim();
    const exitCode = result.status ?? 1;

    assert.equal(
      exitCode,
      0,
      `Expected exit code 0 but got ${exitCode}. stderr: ${stderr}`
    );
    assert.match(stdout, /^\d+$/, `Expected numeric stdout, got: ${stdout}`);
    assert.ok(
      Number.parseInt(stdout, 10) > 0,
      `Expected review count > 0, got: ${stdout}`
    );
  }
);
