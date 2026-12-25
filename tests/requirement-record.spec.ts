// The requirement record of design 26.3.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requirementIssues } from "../src/commands/traceability.ts";

const ROOT = join(import.meta.dir, "..");
const REQUIREMENT_KEYS = ["id", "statement", "level", "source", "checked_by", "applies_to", "since"] as const;
const SOURCE_KEYS = ["sections", "decisions", "tests"] as const;
const SAMPLE_REQUIREMENT = {
  id: "REQ-PIPE-007",
  statement:
    "Every required pipeline step writes one check-result per head, and pr prepare refuses a head with a missing or stale result.",
  level: "blocking",
  source: { sections: ["7.2"], decisions: ["DV31"], tests: ["P24"] },
  checked_by: ["check:pipeline.parity", "test:tests/pipeline/parity.spec.ts"],
  applies_to: ["ai-engineering"],
  since: "6.0.0",
};
test("[REQ-CONF-002] a requirement record has the fields section 26.3 names", () => {
  const seeded = JSON.parse(readFileSync(join(ROOT, "spec", "requirements.json"), "utf8")) as {
    requirements: Record<string, unknown>[];
  };
  expect(seeded.requirements.length).toBeGreaterThan(0);
  for (const record of seeded.requirements) {
    expect(Object.keys(record).sort()).toEqual([...REQUIREMENT_KEYS].sort());
    expect(Object.keys(record.source as Record<string, unknown>).sort()).toEqual([...SOURCE_KEYS].sort());
  }

  expect(requirementIssues(SAMPLE_REQUIREMENT, 0)).toEqual([]);
  for (const field of REQUIREMENT_KEYS) {
    const missingField: Record<string, unknown> = { ...SAMPLE_REQUIREMENT };
    delete missingField[field];
    expect(requirementIssues(missingField, 0).length).toBeGreaterThan(0);
  }
  expect(requirementIssues({ ...SAMPLE_REQUIREMENT, notes: "not in the record" }, 0).length).toBeGreaterThan(0);
  expect(
    requirementIssues({ ...SAMPLE_REQUIREMENT, source: { decisions: ["DV31"], tests: ["P24"] } }, 0).length,
  ).toBeGreaterThan(0);
  expect(
    requirementIssues({ ...SAMPLE_REQUIREMENT, source: { sections: ["7.2"], tests: ["P24"] } }, 0).length,
  ).toBeGreaterThan(0);
  expect(
    requirementIssues({ ...SAMPLE_REQUIREMENT, source: { sections: ["7.2"], decisions: ["DV31"] } }, 0).length,
  ).toBeGreaterThan(0);
  expect(
    requirementIssues({ ...SAMPLE_REQUIREMENT, source: { sections: ["7.2"], decisions: [], tests: [] } }, 0),
  ).toEqual([]);
  expect(
    requirementIssues({ ...SAMPLE_REQUIREMENT, source: { ...SAMPLE_REQUIREMENT.source, decisions: ["not-a-decision"] } }, 0),
  ).toEqual(["requirements[0].source.decisions must be decision ids"]);
  expect(
    requirementIssues({ ...SAMPLE_REQUIREMENT, source: { ...SAMPLE_REQUIREMENT.source, notes: "not in the source" } }, 0)
      .length,
  ).toBeGreaterThan(0);
});
