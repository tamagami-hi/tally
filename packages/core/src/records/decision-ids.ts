const NUMBERED = /^(.*?)(\d+)$/;

interface Form {
  prefix: string;
  width: number;
}

function formOf(id: string): Form | undefined {
  const found = NUMBERED.exec(id);
  if (found === null) return undefined;
  const digits = found[2] ?? "";
  return { prefix: found[1] ?? "", width: digits.startsWith("0") ? digits.length : 0 };
}

const numberIn = (id: string, prefix: string): number | undefined => {
  const found = NUMBERED.exec(id);
  return found !== null && found[1] === prefix ? Number(found[2]) : undefined;
};

export function nextFree(groupIds: readonly string[], allIds: readonly string[]): string[] {
  const forms = new Map<string, number>();
  for (const id of groupIds) {
    const form = formOf(id);
    if (form !== undefined) forms.set(form.prefix, Math.max(forms.get(form.prefix) ?? 0, form.width));
  }
  return [...forms].map(([prefix, width]) => {
    const highest = Math.max(0, ...allIds.map((id) => numberIn(id, prefix) ?? 0));
    return `${prefix}${String(highest + 1).padStart(width, "0")}`;
  });
}

export function nextFreeSaid(groupIds: readonly string[], allIds: readonly string[]): string {
  const free = nextFree(groupIds, allIds);
  if (free.length === 0) return "";
  return free.length === 1 ? `; the next free is ${free[0] ?? ""}` : `; the next free are ${free.join(", ")}`;
}

export interface GroupedId {
  group: string;
  id: string;
}

export function heldByAnotherGroup(decisions: readonly GroupedId[], group: string, id: string): string | undefined {
  const held = decisions.find((one) => one.group !== group && one.id.toLowerCase() === id.toLowerCase());
  if (held === undefined) return undefined;
  const [free] = nextFree([held.id], decisions.map((one) => one.id));
  return `${held.id} is already a decision of ${held.group}${free === undefined ? "; give another id" : `; the next free id is ${free}`}`;
}
