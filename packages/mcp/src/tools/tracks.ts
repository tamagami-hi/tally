import { z } from "zod";
import { closeTrack, declaredOverlaps, editTrack, landOrder, listTracks, noPathsNotice, openTrackWithPlan, openTrials, readTracks } from "@tally/core";
import { plannedTasks } from "../planned-task.ts";
import { ok } from "../respond.ts";
import { CYCLE, WHERE, inSession, reading, type RepoSource } from "../source.ts";
import type { ToolHost } from "../decorate.ts";

export function registerTrackTools(server: ToolHost, source: RepoSource): void {
  server.registerTool(
    "track_open",
    {
      description: "Open a track: the branch track/<name> at main's tip (or `on`'s), its worktree and runner, recording who opened it and why. Its session opens in the answer's `worktree`; `scratch` is its notes folder. An operator session opens any track; a track's session only a child of its own, whose tasks, evidence and hand-offs it may write. `plan` plans its tasks too (`planned`): refused first if it cannot be made; if it fails after, the track stays open with `planProblem`. Every track lands via land_start.",
      inputSchema: {
        sessionId: z.string(),
        name: z.string().describe("lowercase letters, digits, - and _; it names the branch track/<name> and the worktree's folder"),
        purpose: z.string().describe("one line on what the track is for; track_list shows it"),
        parent: z.string().optional().describe("the track this one helps; a track's session leaves it out or names its own track"),
        on: z.string().optional().describe("an open track whose head the branch starts at; it lands once that one has, and a track's session names its own"),
        paths: z.array(z.string()).optional().describe("the only folders or files it may land, from the worktree; left out, any"),
        plan: z.strictObject({ milestone: z.string(), tasks: plannedTasks }).optional().describe("tasks to plan on the new track at once, as task_plan takes them"),
      },
    },
    ({ sessionId, name, purpose, parent, on, paths, plan }) => inSession(source, sessionId, async (repo, session) => {
      const input = { name, purpose, ...(parent === undefined ? {} : { parent }), ...(on === undefined ? {} : { on }), ...(paths === undefined ? {} : { paths }) };
      const { track, runner, scratch, commit, ...planned } = await openTrackWithPlan(repo, session, input, plan);
      const notice = noPathsNotice(track);
      return ok({ ...track, runner, scratch, commit, ...planned, declared: await declaredOverlaps(repo, track.name, track.paths), ...(notice === undefined ? {} : { notice }) });
    }),
  );
  server.registerTool(
    "track_close",
    {
      description: "Close a track track_open made (an operator's session or its parent's): tally removes its landing checkout, worktree and branch and marks it closed. Build output goes (`cleaned`); the agent's .temp/ moves to the repo's .temp/closed/<track>/ (`kept`), but for pipes, sockets, devices (`skipped`) and the tmpdir (`leftOut`). `endSessions: true` first ends its sessions holding no claim. Refused, removing nothing, while it has an open session, open child, claimed task, queued landing, uncommitted work or commits not on main, which the refusal names. Run logs stay.",
      inputSchema: { sessionId: z.string(), name: z.string().describe("the track's name, as track_list shows it"), endSessions: z.boolean().optional() },
    },
    ({ sessionId, name, endSessions }) => inSession(source, sessionId, async (repo, session) => {
      const { track, commit, cleaned, kept, skipped, leftOut, ended } = await closeTrack(repo, session, name, new Date(), { endSessions: endSessions === true });
      return ok({ ...track, cleaned, ...(kept === undefined ? {} : { kept }), ...(skipped === undefined ? {} : { skipped }), ...(leftOut === undefined ? {} : { leftOut }), ...(ended === undefined ? {} : { ended }), commit });
    }),
  );
  server.registerTool(
    "track_edit",
    {
      description: "Widen a track that track_open made (an operator session, or one of its parent): `addPaths` join its paths, no wider than its parent's, and `purpose` replaces its line. A track with no paths may already land anything. The answer holds its paths and `declared`.",
      inputSchema: { sessionId: z.string(), name: z.string(), addPaths: z.array(z.string()).min(1).optional(), purpose: z.string().optional() },
    },
    ({ sessionId, name, addPaths, purpose }) => inSession(source, sessionId, async (repo, session) => {
      const { track, paths, declared, unlimited, commit } = await editTrack(repo, session, { name, addPaths, purpose });
      return ok({ ...track, ...(paths === undefined ? {} : { paths }), declared, ...(unlimited === undefined ? {} : { note: unlimited }), commit });
    }),
  );
  server.registerTool(
    "track_list",
    { description: "Every track of one repository: its name, branch, worktree and parent, its purpose when an agent opened it, the `paths` it may land if limited, whether it is the config's or opened with track_open (`source`), and whether a session is open on it (`hasSession`); open trials, as `trials`.", inputSchema: { order: z.boolean().optional(), cycle: CYCLE, ...WHERE } },
    ({ order, cycle, sessionId, repo: name }) => reading(source, { sessionId, repo: name, cycle }, async (repo) => {
      const trials = await openTrials(repo);
      const tracks = { tracks: await listTracks(repo), ...(trials.length === 0 ? {} : { trials: trials.map(({ name, branch, worktree, head, startedAt, tracks: picked }) => ({ name, branch, worktree, head, startedAt, tracks: picked.map((one) => one.name) })) }) };
      const listed = cycle === undefined ? tracks : { ...tracks, closed: (await readTracks(repo.recordsDir)).tracks };
      return ok(order === true ? { ...listed, ...(await landOrder(repo)) } : listed);
    }),
  );
}
