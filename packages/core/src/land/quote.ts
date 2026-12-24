export const quoted = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;
