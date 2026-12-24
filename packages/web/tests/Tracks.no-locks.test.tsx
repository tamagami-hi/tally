// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Tracks } from "../src/components/Tracks.tsx";
import type { LiveState } from "../src/types.ts";
import { snapshot } from "./fixture.ts";

afterEach(cleanup);

describe("a held named lock on the board", () => {
  test("is not shown, even when an older service's snapshot still carries one", () => {
    const track = snapshot.status.tracks.find((one) => !one.isMain)?.track ?? "";
    const older = { sessions: [], claims: [], queue: [], locks: [{ name: "evidence", agent: "a", track, note: "measuring", since: "2026-12-25T09:00:00.000Z" }] } as unknown as LiveState;

    render(<Tracks status={snapshot.status} state={older} />);

    expect(screen.queryByText("holds evidence")).toBeNull();
  });
});
