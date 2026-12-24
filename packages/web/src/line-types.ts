export interface LivePlace {
  place: number;
  track: string;
  kind: string;
  command: string;
  since: string;
  pid?: number;
  quiet: boolean;
  ticket: string;
}

export interface LiveLine {
  name: string;
  places: number;
  held: LivePlace[];
  waiting: number;
  problem?: string;
}
