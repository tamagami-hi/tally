import { describe, expect, test } from "vitest";
import { judgeRun } from "../../src/records/evidence.ts";
import { totalsOf } from "../../src/records/totals.ts";

const CARGO_WRONG_ARGUMENT = [
  "   Compiling reader v0.1.0 (/work/reader)",
  "    Finished `test` profile [unoptimized + debuginfo] target(s) in 1.20s",
  "     Running unittests src/lib.rs (target/debug/deps/reader-5f1c2a)",
  "error: Unrecognized option: 'bogus'",
  "error: test failed, to rerun pass `--lib`",
].join("\n");

const CARGO_REFUSED_BEFORE_BUILD = [
  "error: unexpected argument '--bogus' found",
  "",
  "  tip: to pass '--bogus' as a value, use '-- --bogus'",
  "",
  "Usage: cargo test [OPTIONS] [TESTNAME] [-- [ARGS]...]",
].join("\n");

const VITEST_DID_NOT_START = [
  " RUN  v4.0.0 /work/web",
  "",
  "⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯",
  "",
  " FAIL  tests/reader.test.ts [ tests/reader.test.ts ]",
  "Error: Failed to load url ./missing (resolved id: ./missing) in /work/web/tests/reader.test.ts. Does the file exist?",
  "",
  " Test Files  1 failed (1)",
  "      Tests  no tests",
  "   Start at  10:00:00",
  "   Duration  310ms",
].join("\n");

const VITEST_CONFIG_ERROR = [
  "failed to load config from /work/web/vitest.config.ts",
  "",
  "⎯⎯⎯⎯⎯⎯⎯ Startup Error ⎯⎯⎯⎯⎯⎯⎯⎯",
  "Error: Cannot find module 'vite-plugin-missing'",
].join("\n");

const judged = (output: string, exit: number) => judgeRun({ kind: "red", exit, ...(totalsOf(output).summary === undefined ? {} : { summary: totalsOf(output).summary }) });

describe("a red that never reached a test", () => {
  test.each([
    ["a cargo test binary refusing a wrong argument", CARGO_WRONG_ARGUMENT, 101],
    ["cargo refusing a wrong argument before it builds", CARGO_REFUSED_BEFORE_BUILD, 1],
    ["a vitest run whose test file failed to load, with no test run", VITEST_DID_NOT_START, 1],
    ["a vitest run that failed to start", VITEST_CONFIG_ERROR, 1],
  ])("is recorded as other: %s", (_case, output, exit) => {
    const verdict = judged(output, exit);

    expect(totalsOf(output).summary?.["failed"] ?? 0).toBe(0);
    expect(verdict.kind).toBe("other");
    expect(verdict.notice).toBe(`recorded as other, not red: it exited ${exit} with no failed test, such as a compile or usage error`);
  });

  test("a red with a failed test is still red", () => {
    expect(judged("test result: FAILED. 3 passed; 1 failed; 0 ignored; 0 measured", 101).kind).toBe("red");
    expect(judged("      Tests  1 failed | 3 passed (4)", 1).kind).toBe("red");
  });
});
