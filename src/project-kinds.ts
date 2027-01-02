// The kinds of project the pinned rules name: the delivery check, init and the help read one list.

import catalogue from "@arcasiles/engineering-rules" with { type: "json" };

export type ProjectKind = string;
export const PROJECT_KINDS: readonly ProjectKind[] = [...new Set(catalogue.rules.flatMap((rule) => ("kinds" in rule ? (rule.kinds as ProjectKind[]) : [])))];
export const isProjectKind = (value: unknown): value is ProjectKind => (PROJECT_KINDS as readonly unknown[]).includes(value);
