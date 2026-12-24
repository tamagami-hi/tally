// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Tracks } from "../src/components/Tracks.tsx";
import { snapshot } from "./fixture.ts";

afterEach(cleanup);

describe("a track opened on another, in the tracks panel", () => {
  test("says on a line of its own under its path which track it stands on", () => {
    const [first, ...rest] = snapshot.status.tracks;
    const tracks = [first, ...rest.map((row, index) => (index === 0 ? { ...row, on: "data" } : row))].filter((row) => row !== undefined);

    render(<Tracks status={{ ...snapshot.status, tracks }} />);

    const line = screen.getByText("data");
    expect(line.tagName).toBe("B");
    expect(line.parentElement?.className).toBe("stands-on");
    expect(line.parentElement?.textContent).toBe("stands on data");
    expect(document.querySelectorAll(".stands-on")).toHaveLength(1);
  });

  test("the stylesheet lets the line wrap rather than be cut", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles.css"), "utf8");

    expect(css).toMatch(/\.track \.stands-on \{[^}]*overflow-wrap: anywhere;[^}]*\}/);
  });
});
