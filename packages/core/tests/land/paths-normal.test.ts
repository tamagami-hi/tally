import { describe, expect, test } from "vitest";
import { checkTrackPaths } from "../../src/land/checks.ts";
import { checksFor, matchesPath } from "../../src/land/path-checks.ts";
import { isUnder, namedFile, normalPath } from "../../src/land/paths.ts";

describe("a path's normal form", () => {
  test("has no surrounding spaces, no leading ./ and no trailing /", () => {
    expect(normalPath("web/")).toBe("web");
    expect(normalPath("./web")).toBe("web");
    expect(normalPath(" ./web/src// ")).toBe("web/src");
    expect(normalPath("././web")).toBe("web");
    expect(normalPath("web/src/x.ts")).toBe("web/src/x.ts");
    expect(normalPath(".web")).toBe(".web");
  });

  test("is empty for the worktree itself", () => {
    expect(normalPath(".")).toBe("");
    expect(normalPath("./")).toBe("");
    expect(normalPath(" ./. ")).toBe("");
  });
});

describe("a file under a track's paths", () => {
  test("is read alike whether the path was stored with a closing slash, a leading ./ or neither", () => {
    expect(isUnder(["web/"], "web/src/x.ts")).toBe(true);
    expect(isUnder(["./web"], "web/src/x.ts")).toBe(true);
    expect(isUnder(["web"], "web/src/x.ts")).toBe(true);
    expect(isUnder(["web"], namedFile("./web/src/x.ts"))).toBe(true);
    expect(isUnder(["web/src/x.ts"], "web/src/x.ts")).toBe(true);
  });

  test("is not a file beside the folder whose name begins the same", () => {
    expect(isUnder(["web"], "web2/x.ts")).toBe(false);
    expect(isUnder(["web/"], "web2/x.ts")).toBe(false);
    expect(isUnder(["web/src"], "web/srcs/x.ts")).toBe(false);
  });

  test("is every file when a stored path names the worktree itself", () => {
    expect(isUnder(["."], "anything/x.ts")).toBe(true);
    expect(isUnder(["./"], "README.md")).toBe(true);
  });
});

describe("a check's path, read the same way", () => {
  test("strips the same things a track's path does, and still reads * as a pattern", () => {
    expect(matchesPath(" web/ ", "web/a.ts")).toBe(true);
    expect(matchesPath("./web/", "web/a.ts")).toBe(true);
    expect(matchesPath(".", "src/a.ts")).toBe(true);
    expect(matchesPath("./web/*.ts", "web/a.ts")).toBe(true);
    expect(matchesPath("web/*.ts", "web/deep/a.ts")).toBe(false);
  });
});

describe("a track with no paths", () => {
  test("lands any file, whether its paths are left out or stored as an empty list", () => {
    const track = { name: "web", worktree: ".temp/worktrees/web", branch: "track/web" };
    const brought = { files: ["src/a.rs"], committed: ["lib/b.rs"] };

    expect(() => checkTrackPaths(track, brought)).not.toThrow();
    expect(() => checkTrackPaths({ ...track, paths: [] }, brought)).not.toThrow();
  });
});

describe("a check's pattern against a file's name as git gives it", () => {
  test("web/* does not choose its check for a file under a folder named ' web', and still does for web/x.ts", () => {
    const check = { name: "web", command: ["true"], paths: ["web/*"] };

    expect(checksFor([check], [" web/x.ts"])).toEqual([]);
    expect(checksFor([check], ["web/x.ts"])).toEqual([check]);
    expect(matchesPath("web/*/", "web/x.ts")).toBe(true);
  });
});
