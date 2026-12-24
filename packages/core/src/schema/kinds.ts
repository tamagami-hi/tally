export const evidenceKinds = ["red", "green", "clippy", "fmt", "sweep", "coverage", "land", "evidence", "other"] as const;

export const RUN_WORDS = ["check", "test", "lint", "typecheck", "build", "integration", "e2e"] as const;

export const KINDS_AND_WORDS = [...evidenceKinds, ...RUN_WORDS] as const;
