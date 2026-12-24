// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Evidence } from "../src/components/Evidence.tsx";

afterEach(cleanup);

describe("a run's time in the build line on the evidence page", () => {
  test("is said beside its own seconds when it waited, and not at all when it did not", () => {
    const ran = { id: "d".repeat(32), task: "data 7 head", track: "data", agent: "runner", kind: "green", command: ["cargo", "test"], cwd: "/w/data", started: "2026-12-25T09:00:00.000Z", seconds: 30, exit: 0 };
    render(<Evidence index={{ milestones: [{ milestone: "B5", records: [{ ...ran, waited: 125 }, { ...ran, id: "e".repeat(32), waited: 0 }, { ...ran, id: "f".repeat(32) }] }] }} />);

    const runs = screen.getAllByRole("listitem").filter((li) => li.classList.contains("run"));

    expect(runs[0]).toHaveTextContent("waited 2 min 5 s in the line");
    expect(runs[1]).not.toHaveTextContent("waited");
    expect(runs[2]).not.toHaveTextContent("waited");
  });
});
