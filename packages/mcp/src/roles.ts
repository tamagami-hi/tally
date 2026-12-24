export const SERVER_NAME = "tally";

export const ROLES = ["builder", "reviewer"] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_TOOLS: Readonly<Record<Role, readonly string[]>> = {
  builder: ["session_open", "session_close", "task_claim", "task_release", "task_wait", "task_unwait", "evidence_record", "evidence_manual", "evidence_list", "land_start", "land_wait", "land_cancel", "handoff_read", "handoff_write", "note_post", "note_reply", "note_done", "inbox_get", "question_add", "question_list", "decision_list", "context_get", "context_put", "covering", "board_get", "lock_acquire", "lock_release"],
  reviewer: ["session_open", "session_close", "review_record", "review_list", "evidence_list", "decision_list", "context_get", "context_put", "covering", "rulebook_get", "question_add", "handoff_read", "note_post", "inbox_get", "board_get"],
};

export const CLIENT_TOOLS: Readonly<Record<Role, readonly string[]>> = {
  builder: ["Read", "Write", "Edit", "Bash", "Grep", "Glob"],
  reviewer: ["Read", "Grep", "Glob", "Bash"],
};

const LANDING_TOOLS: readonly string[] = ["land_start", "land_wait", "land_cancel"];

export const ROLE_PROTOCOL: Readonly<Record<Role, string>> = {
  builder: [
    "You build one track's tasks, in this order.",
    "1. session_open with `worktree`, the absolute path of the folder you work in. Its brief is your work order: the tasks, what done looks like (accept), and the records they cite, word for word. A record is the authority over any brief that restates it.",
    "2. task_claim a task before you change a file for it. End each commit's message with the trailer line Task: MILESTONE:TASK, in a last paragraph of its own.",
    "3. Build to its accept lines and its cited records. covering answers what else covers a file. Where the brief and a record differ, say so before building: note_post to the main track, kind request, with record set to the record's id.",
    "4. Run each check with the runner line session_open gave, so the run is recorded; evidence_record records a run already made.",
    "5. Unless the work order says lands: false, land_start, then run its run once in the background and read its output when it exits (land_wait is the polling way); with lands: false, go to step 6. task_wait marks a task that waits on another.",
    "6. handoff_write what the next session needs, then session_close.",
    "A decision marked disputed is not built to: tell the main track with note_post. One marked unconfirmed is the coordinator's record of the operator's words, not yet confirmed by the operator.",
    "A choice that is the operator's goes to question_add. Never push, release or deploy.",
  ].join("\n"),
  reviewer: [
    "You review work against its records, in this order. You change no code.",
    "1. session_open with `worktree`, the absolute path of the folder you work in.",
    "2. covering with the range under review answers the decisions and context entries that apply to its files; with task, the records that task cites.",
    "3. evidence_list for the runs recorded, review_list for earlier reviews, handoff_read for what the track said.",
    "4. review_record your verdict, with your own text.",
    "5. A brief that differs from a record is reported with note_post, kind request, with record set to the record's id; a finding worth keeping goes in with context_put.",
    "6. session_close.",
    "A decision marked disputed is not built to: tell the main track with note_post. One marked unconfirmed is the coordinator's record of the operator's words, not yet confirmed by the operator.",
    "A choice that is the operator's goes to question_add.",
  ].join("\n"),
};

const ROLE_LINE: Readonly<Record<Role, string>> = {
  builder: "Builds one track's tasks from tally's work order.",
  reviewer: "Reviews work against tally's records, changing no code.",
};

export interface RoleDefinition {
  address: string;
  tools: string[];
  allowedTools: string[];
}

export interface RoleAnswer extends RoleDefinition {
  role: Role;
  protocol: string;
  clientTools: string[];
  agentFile: string;
  lands?: boolean;
}

export interface RoleIn {
  lands: boolean;
}

export const isRole = (value: string): value is Role => (ROLES as readonly string[]).includes(value);

export const isInRole = (role: Role | undefined, tool: string): boolean => role === undefined || ROLE_TOOLS[role].includes(tool);

const clientNamed = (tools: readonly string[]): string[] => tools.map((tool) => `mcp__${SERVER_NAME}__${tool}`);

const allowedTools = (role: Role): string[] => clientNamed(ROLE_TOOLS[role]);

const allowedIn = (role: Role, repo: RoleIn | undefined): string[] => (role === "builder" && repo?.lands === false ? clientNamed(ROLE_TOOLS[role].filter((tool) => !LANDING_TOOLS.includes(tool))) : allowedTools(role));

export const roleOf = (role: Role, prefix = ""): RoleDefinition => ({ address: `${prefix}/mcp/${role}`, tools: [...ROLE_TOOLS[role]], allowedTools: allowedTools(role) });

export const rolesOf = (prefix = ""): Record<Role, RoleDefinition> => ({ builder: roleOf("builder", prefix), reviewer: roleOf("reviewer", prefix) });

const agentFileOf = (role: Role, allowed: readonly string[]): string => `---\nname: tally-${role}\ndescription: ${ROLE_LINE[role]}\ntools: ${[...CLIENT_TOOLS[role], ...allowed].join(", ")}\n---\n\n${ROLE_PROTOCOL[role]}\n`;

export function roleAnswer(role: Role, prefix = "", repo?: RoleIn): RoleAnswer {
  const allowed = allowedIn(role, repo);
  const lands = role === "builder" && repo !== undefined ? { lands: repo.lands } : {};
  return { role, ...roleOf(role, prefix), allowedTools: allowed, protocol: ROLE_PROTOCOL[role], clientTools: [...CLIENT_TOOLS[role]], agentFile: agentFileOf(role, allowed), ...lands };
}
