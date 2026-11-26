// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ToConfirm } from "../src/components/ToConfirm.tsx";
import type { ToConfirmRow } from "../src/types.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const offs = (row: HTMLElement): boolean[] => within(row).getAllByRole("button").map((button) => (button as HTMLButtonElement).disabled);

const rows: ToConfirmRow[] = [
  { id: "DEC-4", group: "core", text: "The reader reads JSON only.", said: "yes, JSON only", via: { session: "s-1", track: "main", agent: "coordinator" }, on: "2026-11-21T09:00:00.000Z" },
  { id: "DEC-5", group: "web", text: "No dark mode yet.", said: "later", via: { session: "s-1", track: "main", agent: "coordinator" }, disputed: true },
];

describe("the decisions to confirm", () => {
  test("show each decision recorded on the operator's word, with the words and who recorded them", () => {
    render(<ToConfirm decisions={rows} />);

    const list = screen.getByRole("region", { name: "Decisions to confirm" });
    const first = within(list).getAllByRole("listitem")[0]!;
    expect(first).toHaveTextContent("core DEC-4");
    expect(first).toHaveTextContent("The reader reads JSON only.");
    expect(first).toHaveTextContent("“yes, JSON only”");
    expect(first).toHaveTextContent("recorded by coordinator on main");
    expect(within(list).getAllByRole("listitem")[1]).toHaveTextContent("marked not yours");
  });

  test("Confirm and Not mine post the operator's mark for that decision", async () => {
    const server = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ decision: {} }))));
    vi.stubGlobal("fetch", server);
    render(<ToConfirm decisions={rows} />);
    const [first, second] = screen.getAllByRole("listitem");

    fireEvent.click(within(first!).getByRole("button", { name: "Not mine" }));
    await waitFor(() => expect(server).toHaveBeenCalledTimes(1));
    fireEvent.click(within(second!).getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(server).toHaveBeenCalledTimes(2));

    const calls = server.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([url, init]) => [url, init.method, (init.headers as Record<string, string>)["x-tally-operator"]])).toEqual([["/api/operator/decisions/core/DEC-4/dispute", "POST", "1"], ["/api/operator/decisions/web/DEC-5/confirm", "POST", "1"]]);
  });

  test("a row already marked not yours offers only Confirm", () => {
    render(<ToConfirm decisions={rows} />);
    const [first, second] = screen.getAllByRole("listitem");

    expect(within(first!).getAllByRole("button").map((button) => button.textContent)).toEqual(["Confirm", "Not mine"]);
    expect(within(second!).getAllByRole("button").map((button) => button.textContent)).toEqual(["Confirm"]);
  });

  test("a row answers a mark that went through at once, with its buttons off, until the next snapshot replaces the list", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ decision: {} })))));
    const { rerender } = render(<ToConfirm decisions={rows} />);
    const [first, second] = screen.getAllByRole("listitem");

    fireEvent.click(within(first!).getByRole("button", { name: "Not mine" }));
    expect(await within(first!).findByText("Marked not yours")).toBeInTheDocument();
    fireEvent.click(within(second!).getByRole("button", { name: "Confirm" }));
    expect(await within(second!).findByText("Confirmed")).toBeInTheDocument();

    expect(offs(first!)).toEqual([true, true]);
    rerender(<ToConfirm decisions={[...rows]} />);
    const [again] = screen.getAllByRole("listitem");
    expect(within(again!).queryByText("Marked not yours")).toBeNull();
    expect(offs(again!)).toEqual([false, false]);
  });

  test("an answer that the mark was already there leaves the row's buttons as they were", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ decision: {}, commit: null, already: true })))));
    render(<ToConfirm decisions={rows} />);
    const [first] = screen.getAllByRole("listitem");

    fireEvent.click(within(first!).getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(offs(first!)).toEqual([false, false]));
    expect(within(first!).queryByRole("status")).toBeNull();
  });

  test("two marks on their way at once each hold, from the list that was shown when its answer came", async () => {
    const answered = (): Response => new Response(JSON.stringify({ decision: {} }));
    let answerFirst: () => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(() => new Promise<Response>((settle) => {
      answerFirst = () => settle(answered());
    })).mockImplementationOnce(() => Promise.resolve(answered())));
    const { rerender } = render(<ToConfirm decisions={rows} />);
    const [first, second] = screen.getAllByRole("listitem");

    fireEvent.click(within(first!).getByRole("button", { name: "Confirm" }));
    rerender(<ToConfirm decisions={[...rows]} />);
    fireEvent.click(within(second!).getByRole("button", { name: "Confirm" }));
    expect(await within(second!).findByText("Confirmed")).toBeInTheDocument();
    answerFirst();

    expect(await within(first!).findByText("Confirmed")).toBeInTheDocument();
    expect(within(second!).getByText("Confirmed")).toBeInTheDocument();
    expect([...offs(first!), ...offs(second!)]).toEqual([true, true, true]);
  });

  test("a mark on its way holds back its own row only", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
    render(<ToConfirm decisions={rows} />);
    const [first, second] = screen.getAllByRole("listitem");

    fireEvent.click(within(first!).getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(within(first!).getByRole("button", { name: "Confirm" })).toBeDisabled());
    expect(offs(second!)).toEqual([false]);
  });

  test("say when a mark did not go through", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "a cycle close is being finished" }), { status: 400 }))));
    render(<ToConfirm decisions={rows} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Confirm" })[0]!);

    expect(await screen.findByRole("alert")).toHaveTextContent("That did not go through: a cycle close is being finished.");
  });

  test("a mark that did not go through gives the row its buttons back", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: "refused" }), { status: 400 }))));
    render(<ToConfirm decisions={rows} />);
    const [first] = screen.getAllByRole("listitem");

    fireEvent.click(within(first!).getByRole("button", { name: "Not mine" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That did not go through: refused.");
    expect(offs(first!)).toEqual([false, false]);
    expect(within(first!).queryByRole("status")).toBeNull();
  });

  test("show nothing when no decision waits", () => {
    const { container } = render(<ToConfirm decisions={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});
