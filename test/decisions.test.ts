import { test, expect, beforeAll, afterAll, setDefaultTimeout } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadDecisions, decisionsDirFor, decisionsSummary } from "../src/cli/decisions.js";

// The CLI tests spawn a child process each; give them room on a loaded machine.
setDefaultTimeout(30_000);

const BIN = fileURLToPath(new URL("../src/cli/bin.ts", import.meta.url));

let base: string;

const fm = (lines: string[]) => `---\n${lines.join("\n")}\n---\n\n# Decision\n`;

/** A repo whose records are all sound. */
const CLEAN: Record<string, string> = {
  // superseded, with a successor that points back
  "0001-queue-in-redis.md": fm([
    "status: superseded",
    "date: 2025-01-10",
    "superseded_by: 0003-queue-in-postgres",
    "governs:",
    "  - specs/behaviors/jobs.md",
  ]),
  // accepted, governs two specs, one with an anchor
  "0002-no-realtime-sync.md": fm([
    "status: accepted",
    "date: 2025-02-01",
    "governs: [specs/behaviors/jobs.md, specs/principles.md#offline-first-beats-fresh]",
  ]),
  // the successor: supersedes written as a list
  "0003-queue-in-postgres.md": fm([
    "status: accepted",
    "date: 2025-03-15",
    "supersedes: [0001-queue-in-redis]",
    "governs:",
    "  - specs/behaviors/jobs.md",
  ]),
  // still under review on a planning branch; the template's empty fields are left in
  "0004-export-format.md": fm(["status: proposed", "date: 2025-04-02", "supersedes: []", "superseded_by:", "governs: []"]),
  "README.md": "# Decisions\n",
};

/** A repo with one of every problem the checks catch. */
const BROKEN: Record<string, string> = {
  "0001-first.md": fm(["status: accepted", "date: 2025-01-01", "governs: [specs/missing.md]"]),
  // duplicate id
  "0001-also-first.md": fm(["status: accepted", "date: 2025-01-02", "governs: []"]),
  // superseded with no successor named
  "0002-no-successor.md": fm(["status: superseded", "date: 2025-01-03", "governs: []"]),
  // superseded by a record that does not exist
  "0003-ghost-successor.md": fm(["status: superseded", "date: 2025-01-04", "superseded_by: 0099-nope", "governs: []"]),
  // superseded by a record that does not point back
  "0004-one-way.md": fm(["status: superseded", "date: 2025-01-05", "superseded_by: 0005-forgetful", "governs: []"]),
  "0005-forgetful.md": fm(["status: accepted", "date: 2025-01-06", "governs: []"]),
  // supersedes a record that was never flipped to superseded
  "0006-eager.md": fm(["status: accepted", "date: 2025-01-07", "supersedes: 0005-forgetful", "governs: []"]),
  // superseded_by set but status not flipped
  "0007-half-flipped.md": fm(["status: accepted", "date: 2025-01-08", "superseded_by: 0006-eager", "governs: []"]),
  "0008-odd-status.md": fm(["status: rejected", "date: 2025-01-09", "governs: []"]),
  "notes.md": fm(["status: accepted", "date: 2025-01-10", "governs: []"]),
  "0009-bare.md": "# No frontmatter\n",
};

function scaffold(name: string, records: Record<string, string>): string {
  const root = join(base, name);
  mkdirSync(join(root, "specs", "decisions"), { recursive: true });
  mkdirSync(join(root, "specs", "behaviors"), { recursive: true });
  mkdirSync(join(root, "plans"), { recursive: true });
  writeFileSync(join(root, "specs", "behaviors", "jobs.md"), "# Behavior: Jobs\n");
  writeFileSync(join(root, "specs", "principles.md"), "# Principles\n");
  writeFileSync(join(root, "plans", "jobs.md"), "---\nstatus: planned\ndepends: []\n---\n");
  for (const [file, body] of Object.entries(records)) {
    writeFileSync(join(root, "specs", "decisions", file), body);
  }
  return root;
}

let clean: string;
let broken: string;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "specops-decisions-test-"));
  clean = scaffold("clean", CLEAN);
  broken = scaffold("broken", BROKEN);
  mkdirSync(join(base, "bare", "plans"), { recursive: true });
  writeFileSync(join(base, "bare", "plans", "jobs.md"), "---\nstatus: planned\ndepends: []\n---\n");
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

const dirOf = (root: string) => join(root, "specs", "decisions");

function run(args: string[], cwd: string) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", cwd });
}

test("parses records and reports nothing for a sound set", () => {
  const { decisions, warnings } = loadDecisions(dirOf(clean));
  expect(warnings).toEqual([]);
  expect(decisions.map((d) => d.id)).toEqual(["0001", "0002", "0003", "0004"]);
  const [first, second, third] = decisions;
  expect(first!.status).toBe("superseded");
  expect(first!.supersededBy).toBe("0003-queue-in-postgres");
  expect(first!.date).toBe("2025-01-10");
  expect(second!.governs).toEqual(["specs/behaviors/jobs.md", "specs/principles.md#offline-first-beats-fresh"]);
  expect(third!.supersedes).toEqual(["0001-queue-in-redis"]);
  expect(decisionsSummary(decisions)).toBe("2 accepted · 1 proposed · 1 superseded");
});

test("a missing decisions directory is an empty result, not an error", () => {
  expect(loadDecisions(dirOf(join(base, "bare")))).toEqual({ decisions: [], warnings: [] });
});

test("the decisions directory sits beside the plans directory", () => {
  expect(decisionsDirFor(join(clean, "plans"))).toBe(dirOf(clean));
});

test("warns on a governs path that does not exist", () => {
  const { warnings } = loadDecisions(dirOf(broken));
  expect(warnings).toContain('0001-first: governs "specs/missing.md" which does not exist');
});

test("warns on a duplicate id", () => {
  const { warnings } = loadDecisions(dirOf(broken));
  expect(warnings).toContain("decision id 0001 is used by 2 records: 0001-also-first, 0001-first");
});

test("warns on each way a supersession can be broken", () => {
  const { warnings } = loadDecisions(dirOf(broken));
  expect(warnings).toContain("0002-no-successor: status: superseded with no superseded_by");
  expect(warnings).toContain('0003-ghost-successor: superseded_by "0099-nope" which has no record');
  expect(warnings).toContain("0004-one-way: superseded_by 0005-forgetful, whose supersedes does not point back");
  expect(warnings).toContain('0006-eager: supersedes 0005-forgetful, which is still "accepted"');
  expect(warnings).toContain('0007-half-flipped: has superseded_by but status is "accepted", not superseded');
});

test("warns on an unknown status, a bad filename and missing frontmatter", () => {
  const { warnings } = loadDecisions(dirOf(broken));
  expect(warnings).toContain('0008-odd-status: unknown status "rejected"');
  expect(warnings.some((w) => w.startsWith("notes: filename is not NNNN-slug.md"))).toBe(true);
  expect(warnings).toContain("0009-bare.md: no YAML frontmatter, skipping");
});

test("a reference by bare number resolves the same as one by full slug", () => {
  const root = scaffold("bare-number", {
    "0001-old.md": fm(["status: superseded", "date: 2025-01-01", "superseded_by: 0002", "governs: []"]),
    "0002-new.md": fm(["status: accepted", "date: 2025-01-02", "supersedes: 0001", "governs: []"]),
  });
  expect(loadDecisions(dirOf(root)).warnings).toEqual([]);
});

test("`specops decisions` lists the records with a summary", () => {
  const r = run(["decisions"], clean);
  expect(r.status).toBe(0);
  expect(r.stdout).toContain("summary: 2 accepted · 1 proposed · 1 superseded");
  expect(r.stdout).toContain("0003-queue-in-postgres");
  expect(r.stdout).not.toContain("warnings");
});

test("`specops decisions --status` filters the list", () => {
  const r = run(["decisions", "--status", "proposed"], clean);
  expect(r.status).toBe(0);
  expect(r.stdout).toContain("0004-export-format");
  expect(r.stdout).not.toContain("0003-queue-in-postgres");
});

test("`specops decisions` reports warnings and rejects a bad status or flag", () => {
  const listed = run(["decisions"], broken);
  expect(listed.status).toBe(0);
  expect(listed.stdout).toContain("warnings[");
  expect(listed.stdout).toContain("decision id 0001 is used by 2 records");

  expect(run(["decisions", "--status", "rejected"], clean).status).toBe(2);
  expect(run(["decisions", "--nope"], clean).status).toBe(2);
});

test("`specops decisions` has a definitive empty state", () => {
  const r = run(["decisions"], join(base, "bare"));
  expect(r.status).toBe(0);
  expect(r.stdout).toContain("no decisions directory");
});

test("the dashboard carries a decisions line and the decision warnings", () => {
  const ok = run([], clean);
  expect(ok.status).toBe(0);
  expect(ok.stdout).toContain("decisions: 2 accepted · 1 proposed · 1 superseded");

  const bad = run([], broken);
  expect(bad.stdout).toContain("0002-no-successor: status: superseded with no superseded_by");

  const none = run([], join(base, "bare"));
  expect(none.status).toBe(0);
  expect(none.stdout).not.toContain("decisions:");
  expect(none.stdout).not.toContain("specops decisions");
});
