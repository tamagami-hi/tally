import { sinceText } from "../format.ts";
import type { LiveLine, LivePlace } from "../types.ts";

const countText = (line: LiveLine): string => `${line.held.length} of ${line.places} places held${line.waiting > 0 ? `, ${line.waiting} waiting` : ""}`;

const whoText = (place: LivePlace): string => `place ${place.place}: ${place.track}'s ${place.kind}${place.quiet ? ", its beat gone quiet" : ""}`;

const titleOf = (place: LivePlace): string => `${place.ticket}${place.pid === undefined ? "" : `, process ${place.pid}`}`;

function Place({ place }: { place: LivePlace }) {
  return (
    <li className={place.quiet ? "line-place line-quiet" : "line-place"} title={titleOf(place)}>
      <span className="line-who">{whoText(place)}</span>
      <span className="line-command">{place.command}</span>
      {place.since === "" ? null : <span className="line-since">{sinceText(place.since)}</span>}
    </li>
  );
}

export function Lines({ lines }: { lines: readonly LiveLine[] | undefined }) {
  if (lines === undefined || lines.length === 0) return null;
  return (
    <section className="build-lines" aria-label="Build lines">
      {lines.map((line) => (
        <div key={line.name} className="line-box">
          <div className="line-head">
            <span>{line.name} line</span>
            <span className="line-count">{countText(line)}</span>
          </div>
          {line.held.length === 0 ? null : <ul className="line-places">{line.held.map((place) => <Place key={place.place} place={place} />)}</ul>}
          {line.problem === undefined ? null : <p className="line-problem">{line.problem}</p>}
        </div>
      ))}
    </section>
  );
}
