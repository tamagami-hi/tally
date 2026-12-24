// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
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
