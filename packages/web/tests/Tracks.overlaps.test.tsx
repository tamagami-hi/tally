// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Tracks } from "../src/components/Tracks.tsx";
import { snapshot } from "./fixture.ts";

afterEach(cleanup);

describe("the files two open tracks change", () => {
  test("are listed in the tracks panel with the tracks that change each, and how many more", () => {
    const overlaps = { files: [{ file: "web/a.ts", tracks: ["alpha", "beta"] }, { file: "api/b.rs", tracks: ["alpha", "beta"] }], total: 5 };

    render(<Tracks status={{ ...snapshot.status, overlaps }} />);

    const list = screen.getByLabelText("Files two open tracks change");
    expect(within(list).getByText("web/a.ts")).toBeInTheDocument();
    expect(within(list).getAllByText("alpha, beta")).toHaveLength(2);
    expect(within(list).getByText("and 3 more")).toBeInTheDocument();
  });

  test("are not shown when no file is changed by two tracks", () => {
    render(<Tracks status={{ ...snapshot.status, overlaps: { files: [], total: 0 } }} />);

    expect(screen.queryByLabelText("Files two open tracks change")).toBeNull();
  });
});

describe("the layout of the files two open tracks change", () => {
  test("gives each file's name its own line, not a cell that shrinks or cuts it, with the tracks beneath", () => {
    const overlaps = { files: [{ file: "shared/a-rather-long/path/to/the-file.txt", tracks: ["one", "two"] }], total: 1 };

    render(<Tracks status={{ ...snapshot.status, overlaps }} />);

    const name = screen.getByText("shared/a-rather-long/path/to/the-file.txt");
    const entry = name.closest("li") as HTMLElement;
    expect(name.className).toBe("shared-path");
    expect(entry.className).toBe("shared-file");
    expect(entry.querySelector(".truncate, .file")).toBeNull();
    expect(entry.lastElementChild?.className).toBe("shared-tracks");
    expect(entry.lastElementChild?.textContent).toBe("one, two");
  });

  test("the stylesheet breaks a long name inside the path and keeps its tracks quieter", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles.css"), "utf8");

    expect(css).toMatch(/\.shared-path \{[^}]*overflow-wrap: anywhere;[^}]*\}/);
    expect(css).toMatch(/\.shared-path \{[^}]*white-space: normal;[^}]*\}/);
    expect(css).toMatch(/\.shared-tracks \{[^}]*color: var\(--faint\);[^}]*\}/);
  });
});
