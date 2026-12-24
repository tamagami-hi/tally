import type { CSSProperties } from "react";
import { branchColours, paintOf, rankBranches } from "../branches.ts";
import { statusClass } from "../format.ts";
import { Lines } from "./Lines.tsx";
import type { EvidenceIndex, LiveState, Overlaps, StatusData, TrackRow } from "../types.ts";

function Changes({ track }: { track: TrackRow }) {
  const adds = track.files.reduce((n, f) => n + (Number(f.add) || 0), 0);
  const dels = track.files.reduce((n, f) => n + (Number(f.del) || 0), 0);
  return (
    <details className="changes" open={track.files.length <= 12}>
      <summary>
        <span>CHANGES</span>
        <span className="mono"><span className="add">+{adds}</span> <span className="del">-{dels}</span></span>
      </summary>
      <ul>
        {track.files.map((file) => (
          <li key={file.path} className="file">
            <span className={`status ${statusClass(file.status)}`}>{file.status === "??" ? "?" : file.status}</span>
            <span className="truncate" title={file.path}>{file.path}</span>
            <span className="diff">{file.add === "" ? "" : <><span className="add">+{file.add}</span> <span className="del">-{file.del}</span></>}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Track({ track, state, paint }: { track: TrackRow; state: LiveState | undefined; paint: CSSProperties }) {
  const sessions = state?.sessions.filter((s) => s.track === track.track) ?? [];
  const locks = state?.locks.filter((l) => l.track === track.track) ?? [];
  const queue = state?.queue ?? [];
  const place = queue.findIndex((ticket) => ticket.track === track.track);
  const turn = queue[place];
  const landing = place === -1 ? null : turn?.state === "turn" ? <span className="chip chip-active chip-wrap">landing: {turn.running ?? "checks running"}</span> : <span className="chip chip-line chip-wrap">in the landing queue, {place} ahead</span>;
  const condition = track.dirty === 0 ? <span className="chip chip-done">clean</span> : <span className="chip chip-active">{track.dirty} uncommitted</span>;
  return (
    <li className={`track ${track.isMain ? "main" : ""}`} style={paint}>
      <div className="track-top">
        <span className="branch-name mono truncate">{track.branch}</span>
        {condition}
      </div>
      <div className="path">{track.isMain ? "the operator's checkout" : track.path}</div>
      {track.on === undefined ? null : <div className="stands-on">stands on <b>{track.on}</b></div>}
      {sessions.length + locks.length > 0 || landing !== null ? (
        <div className="chips">
          {landing}
          {sessions.map((s) => <span key={s.id} className="chip chip-accent">{s.agent} working</span>)}
          {locks.map((l) => <span key={l.name} className="chip chip-active" title={l.note}>holds {l.name}</span>)}
        </div>
      ) : null}
      <div className="commit truncate" title={track.subject}><span className="hash">{track.head}</span>{track.subject}</div>
      <dl className="kv">
        <dt>Last commit</dt><dd className="v">{track.when}</dd>
        {track.isMain ? null : <><dt>Ahead / behind main</dt><dd className="v">+{track.ahead} / -{track.behind}</dd></>}
      </dl>
      {track.dirty === 0 ? <div className="clean-line">✓ Nothing uncommitted</div> : null}
      {track.dirty > 0 ? <Changes track={track} /> : null}
    </li>
  );
}

function Shared({ overlaps }: { overlaps: Overlaps | undefined }) {
  if (overlaps === undefined || overlaps.total === 0) return null;
  const more = overlaps.total - overlaps.files.length;
  return (
    <details className="changes shared" open aria-label="Files two open tracks change">
      <summary>
        <span>CHANGED BY TWO TRACKS</span>
        <span className="mono">{overlaps.total}</span>
      </summary>
      <ul>
        {overlaps.files.map((one) => (
          <li key={one.file} className="shared-file">
            <span className="shared-path">{one.file}</span>
            <span className="shared-tracks">{one.tracks.join(", ")}</span>
          </li>
        ))}
        {more > 0 ? <li className="shared-file"><span className="shared-tracks">and {more} more</span></li> : null}
      </ul>
    </details>
  );
}

interface TracksProps {
  status: StatusData;
  state?: LiveState | undefined;
  evidence?: EvidenceIndex | undefined;
}

export function Tracks({ status, state, evidence }: TracksProps) {
  const colours = branchColours(status.tracks);
  const dirty = status.tracks.filter((t) => t.dirty > 0).length;
  return (
    <section className="tracks" aria-label="Tracks" data-summary={`${status.tracks.length} · ${dirty} with uncommitted work`}>
      <Lines lines={state?.lines} />
      <Shared overlaps={status.overlaps} />
      {rankBranches(status.tracks, state, evidence).map((track) => <Track key={track.branch} track={track} state={state} paint={paintOf(colours, track.branch)} />)}
    </section>
  );
}

export const tracksSummary = (status: StatusData): string => `${status.tracks.length} · ${status.tracks.filter((t) => t.dirty > 0).length} with uncommitted work`;
