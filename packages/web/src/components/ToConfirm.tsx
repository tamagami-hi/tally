import { useEffect, useRef, useState } from "react";
import { here } from "../place.ts";
import { operate } from "../repos.ts";
import type { ToConfirmRow } from "../types.ts";

const LOCALE = "en-GB";

type Mark = "confirm" | "dispute";

const DONE: Readonly<Record<Mark, string>> = { confirm: "Confirmed", dispute: "Marked not yours" };

interface Marked {
  list: readonly ToConfirmRow[];
  rows: Readonly<Record<string, Mark>>;
}

const when = (time: string): string => new Date(time).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" });

const markPath = (row: ToConfirmRow, mark: Mark): string => `${here().api}/operator/decisions/${encodeURIComponent(row.group)}/${encodeURIComponent(row.id)}/${mark}`;

const keyOf = (row: ToConfirmRow): string => `${row.group}/${row.id}`;

const without = (keys: ReadonlySet<string>, key: string): ReadonlySet<string> => new Set([...keys].filter((one) => one !== key));

const isAlready = (answer: unknown): boolean => typeof answer === "object" && answer !== null && (answer as { already?: unknown }).already === true;

export function ToConfirm({ decisions }: { decisions: ToConfirmRow[] }) {
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [marked, setMarked] = useState<Marked>({ list: decisions, rows: {} });
  const shown = useRef<readonly ToConfirmRow[]>(decisions);
  useEffect(() => {
    shown.current = decisions;
  }, [decisions]);
  if (decisions.length === 0) return null;
  const done = marked.list === decisions ? marked.rows : {};
  const act = (row: ToConfirmRow, mark: Mark): void => {
    const key = keyOf(row);
    setBusy((was) => new Set([...was, key]));
    setFailed(undefined);
    operate("POST", markPath(row, mark), {}).then(
      (answer) => {
        setBusy((was) => without(was, key));
        if (isAlready(answer)) return;
        const list = shown.current;
        setMarked((was) => ({ list, rows: { ...(was.list === list ? was.rows : {}), [key]: mark } }));
      },
      (error: unknown) => {
        setBusy((was) => without(was, key));
        setFailed(error instanceof Error ? error.message : String(error));
      },
    );
  };
  return (
    <section className="to-confirm" aria-label="Decisions to confirm">
      <strong>Decisions to confirm</strong>
      {failed === undefined ? null : <div role="alert">{`That did not go through: ${failed}.`}</div>}
      <ul>
        {decisions.map((row) => {
          const key = keyOf(row);
          const mark = done[key];
          const isOff = busy.has(key) || mark !== undefined;
          return (
            <li key={key}>
              <div><span className="mono">{`${row.group} ${row.id}`}</span>{row.disputed === true ? " · marked not yours" : ""}</div>
              <p>{row.text}</p>
              <blockquote className="small">{`“${row.said}”`}</blockquote>
              <p className="faint small">{`recorded by ${row.via.agent} on ${row.via.track}${row.on === undefined ? "" : `, ${when(row.on)}`}`}</p>
              <div className="to-confirm-actions">
                <button type="button" className="button" disabled={isOff} onClick={() => act(row, "confirm")}>Confirm</button>
                {row.disputed === true ? null : <button type="button" className="button" disabled={isOff} onClick={() => act(row, "dispute")}>Not mine</button>}
                {mark === undefined ? null : <span role="status" className="small">{DONE[mark]}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
