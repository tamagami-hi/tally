// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Board } from "../src/components/Board.tsx";
import type { MilestoneRow, StatusData } from "../src/types.ts";
import { snapshot } from "./fixture.ts";

afterEach(cleanup);

const BUILT = { commit: "abc1234", track: "data", at: "2026-12-24T10:00:00+00:00" };

const row = (more: Partial<MilestoneRow>): MilestoneRow => ({ id: "B2", stage: "B", name: "store", track: "data", weight: 1, share: 0.25, count: [1, 4], notes: [], finished: false, tasks: [], ...more });

const statusOf = (rows: MilestoneRow[]): StatusData => ({ ...snapshot.status, stages: [{ id: "B", name: "widen", state: "open" }], rows, stagePct: { B: 0.25 } });

describe("a task built and waiting, on the board", () => {
  test("has a line of its own in its milestone, marked built, with its track and commit, and the count gains its second figure", () => {
    const tasks = [{ id: "4 manifest", track: "data", status: "planned", built: BUILT }, { id: "5 transcoder", track: "data", status: "planned" }];

    render(<Board status={statusOf([row({ tasks, builtCount: 1 })])} />);

    const text = screen.getByText("4 manifest, on data at abc1234");
    const line = text.closest("li") as HTMLElement;
    expect(line.className).toBe("built-task");
    expect(text.className).toBe("built-text");
    expect(line.firstElementChild?.className).toBe("chip chip-built");
    expect(line.firstElementChild?.textContent).toBe("built");
    expect(line.children).toHaveLength(2);
    expect(screen.queryByText(/5 transcoder, on/)).toBeNull();
    expect(screen.getByText("1/4").className).toBe("count");
    expect(screen.getByText("1 built").className).toBe("count-built");
  });

  test("a milestone with nothing built shows neither", () => {
    render(<Board status={statusOf([row({ tasks: [{ id: "4 manifest", track: "data", status: "planned" }] })])} />);

    expect(screen.queryByText("built")).toBeNull();
    expect(document.querySelector(".count-built, .built-task")).toBeNull();
  });

  test("the stylesheet gives the line its own rules: the name breaks inside rather than being cut, and the mark is quiet", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles.css"), "utf8");

    expect(css).toMatch(/\.built-task \{[^}]*display: flex;[^}]*\}/);
    expect(css).toMatch(/\.built-text \{[^}]*overflow-wrap: anywhere;[^}]*\}/);
    expect(css).toMatch(/\.built-text \{[^}]*min-width: 0;[^}]*\}/);
    expect(css).toMatch(/\.chip-built \{[^}]*color: var\(--active\);[^}]*\}/);
    expect(css).toMatch(/\.milestone-done \.count-built \{[^}]*font-family: var\(--mono\);[^}]*\}/);
  });
});
