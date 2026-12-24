// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Tracks } from "../src/components/Tracks.tsx";
import type { LiveLine, LiveState } from "../src/types.ts";
import { snapshot } from "./fixture.ts";

afterEach(cleanup);

const LONG = "cargo test --workspace --all-features -- --test-threads=1 a-rather-long/path/to/a/test/file.rs";

const line: LiveLine = { name: "build", places: 2, waiting: 3, held: [{ place: 1, track: "api", kind: "green", command: LONG, since: "2026-12-25T09:00:00.000Z", pid: 4242, quiet: false, ticket: "000000001-1-1" }, { place: 2, track: "web", kind: "build", command: "npm run build", since: "2026-12-25T09:05:00.000Z", quiet: true, ticket: "000000002-1-2" }] };

const state = (lines?: LiveLine[]): LiveState => ({ sessions: [], claims: [], locks: [], queue: [], ...(lines === undefined ? {} : { lines }) });

describe("the build lines on the board", () => {
  test("say who holds each place, the command whole, whether its beat went quiet, and how many wait", () => {
    render(<Tracks status={snapshot.status} state={state([line])} />);

    const box = screen.getByLabelText("Build lines");
    expect(within(box).getByText("build line")).toBeInTheDocument();
    expect(within(box).getByText("2 of 2 places held, 3 waiting")).toBeInTheDocument();
    expect(within(box).getByText("place 1: api's green")).toBeInTheDocument();
    expect(within(box).getByText(LONG)).toBeInTheDocument();
    expect(within(box).getByText("place 2: web's build, its beat gone quiet")).toBeInTheDocument();
    expect(within(box).getByText(LONG).closest("li")?.getAttribute("title")).toContain("process 4242");
  });

  test("are not shown where the config names no line", () => {
    render(<Tracks status={snapshot.status} state={state()} />);

    expect(screen.queryByLabelText("Build lines")).toBeNull();
  });

  test("wrap a long command inside its column, with classes of their own", () => {
    render(<Tracks status={snapshot.status} state={state([line])} />);

    const command = screen.getByText(LONG);
    expect(command.className).toBe("line-command");
    expect(command.closest("li")?.className).toBe("line-place");
    expect(command.closest("li")?.querySelector(".truncate, .file, .chip")).toBeNull();
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles.css"), "utf8");
    expect(css).toMatch(/\.line-command \{[^}]*overflow-wrap: anywhere;[^}]*\}/);
    expect(css).toMatch(/\.line-command \{[^}]*white-space: normal;[^}]*\}/);
    expect(css).toMatch(/\.line-place \{[^}]*min-width: 0;[^}]*\}/);
  });
});
