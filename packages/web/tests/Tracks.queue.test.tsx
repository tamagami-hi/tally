// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Tracks } from "../src/components/Tracks.tsx";
import type { LiveState, LiveTicket } from "../src/types.ts";
import { snapshot } from "./fixture.ts";

afterEach(cleanup);

const queue = (entries: LiveTicket[]): LiveState => ({ sessions: [], claims: [], locks: [], queue: entries });

describe("a track that is landing", () => {
  test("says its checks are running while it has its turn", () => {
    render(<Tracks status={snapshot.status} state={queue([{ ticket: "t1", track: "alpha", agent: "claude", state: "turn", since: "2026-11-12T10:00:00Z" }])} />);

    const track = screen.getByText("track/alpha").closest("li") as HTMLElement;
    expect(within(track).getByText("landing: checks running")).toBeInTheDocument();
  });

  test("says where it waits in the queue", () => {
    render(<Tracks status={snapshot.status} state={queue([{ ticket: "t0", track: "beta", agent: "kiro", state: "turn", since: "s" }, { ticket: "t1", track: "alpha", agent: "claude", state: "queued", since: "s" }])} />);

    const track = screen.getByText("track/alpha").closest("li") as HTMLElement;
    expect(within(track).getByText("in the landing queue, 1 ahead")).toBeInTheDocument();
  });

  test("shows nothing about landing for a track with no ticket", () => {
    render(<Tracks status={snapshot.status} state={queue([])} />);

    expect(screen.queryByText(/landing/)).toBeNull();
  });
});

describe("a track at its turn that says what it runs", () => {
  test("shows the commit, the check and the minutes in its chip", () => {
    render(<Tracks status={snapshot.status} state={queue([{ ticket: "t1", track: "alpha", agent: "claude", state: "turn", since: "2026-11-12T10:00:00Z", running: "commit 2 of 5, check api, 6 min" }])} />);

    const track = screen.getByText("track/alpha").closest("li") as HTMLElement;
    expect(within(track).getByText("landing: commit 2 of 5, check api, 6 min")).toBeInTheDocument();
  });
});

describe("the landing's chip on a track's card", () => {
  test("carries the class that lets it wrap onto a second line inside the card", () => {
    render(<Tracks status={snapshot.status} state={queue([{ ticket: "t1", track: "alpha", agent: "claude", state: "turn", since: "s", running: "commit 2 of 5, check api, 6 min" }])} />);

    const chip = screen.getByText("landing: commit 2 of 5, check api, 6 min");
    expect(chip.classList.contains("chip-wrap")).toBe(true);
  });

  test("the stylesheet lets a wrapping chip break inside the card", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles.css"), "utf8");

    expect(css).toMatch(/\.chip-wrap \{[^}]*white-space: normal;[^}]*\}/);
    expect(css).toMatch(/\.chip-wrap \{[^}]*max-width: 100%;[^}]*\}/);
    expect(css).toMatch(/\.chip-wrap \{[^}]*overflow-wrap: anywhere;[^}]*\}/);
  });
});
