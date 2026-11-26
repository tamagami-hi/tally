import { describe, expect, test } from "vitest";
import { buildersLand, configSchema } from "../../src/schema/config.ts";

const minimal = {
  schema: 1,
  name: "Example",
  tracks: [{ name: "data", worktree: ".temp/worktrees/data", branch: "track/data" }],
  stages: [{ id: "A", name: "the thin slice", weight: 1 }],
  commands: { test: ["true"] },
  fingerprint: { paths: ["src"], exclude: [] },
  identity: { name: "operator", email: "operator@example.com" },
};

describe("who lands, in the config", () => {
  test("a config with no roles, as 0.9.5 wrote it, reads as before and its builders land", () => {
    const config = configSchema.parse(minimal);

    expect(config.roles).toBeUndefined();
    expect(buildersLand(config)).toBe(true);
  });

  test("roles.builder.lands is kept as given, and only false keeps builders from landing", () => {
    const off = configSchema.parse({ ...minimal, roles: { builder: { lands: false } } });
    const on = configSchema.parse({ ...minimal, roles: { builder: { lands: true } } });
    const bare = configSchema.parse({ ...minimal, roles: { builder: {} } });

    expect(off.roles).toEqual({ builder: { lands: false } });
    expect(buildersLand(off)).toBe(false);
    expect(buildersLand(on)).toBe(true);
    expect(buildersLand(bare)).toBe(true);
  });

  test("refuses a lands that is not a boolean", () => {
    expect(() => configSchema.parse({ ...minimal, roles: { builder: { lands: "no" } } })).toThrow();
  });
});
