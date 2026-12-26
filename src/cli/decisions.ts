/**
 * Decision-record parser + hygiene checks. A decision record lives at
 * `specs/decisions/NNNN-slug.md` and holds the reasoning behind a choice: the
 * options weighed, the one that won, the ones that lost. Like plans.ts, this
 * reads frontmatter with narrow regexes (no YAML lib) and only the fields the
 * decisions protocol defines (status, date, supersedes, superseded_by, governs).
 *
 * The checks are the cross-file ones an agent can't reliably do by eye: ids are
 * unique, every `governs` path exists, and a supersession links both ways. Two
 * more guard the protocol's nevers: a record must not be created as `accepted`
 * (read from git history), and must not say "reason not recorded".
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { readFrontmatter, parseList } from "./plans.js";
import { historyAvailable, statusWhenAdded } from "./git.js";

export const VALID_DECISION_STATUSES = ["proposed", "accepted", "superseded"] as const;

export interface Decision {
  /** The zero-padded number from the filename (`0007`); empty when the filename has none. */
  id: string;
  /** Filename without `.md` (`0007-queue-in-postgres`). */
  slug: string;
  file: string;
  status: string;
  date: string | null;
  supersedes: string[];
  supersededBy: string | null;
  governs: string[];
}

export interface DecisionsResult {
  decisions: Decision[];
  warnings: string[];
}

const FILENAME = /^(\d{4})-[a-z0-9][a-z0-9-]*$/;
const FILLER = /reason not recorded/i;

/** The leading number of a record reference, so `0007` and `0007-queue-in-postgres` name the same record. */
function refId(ref: string): string {
  const m = ref.match(/^(\d+)/);
  return m ? m[1]!.padStart(4, "0") : ref;
}

/**
 * A scalar on its own line. Unlike the plan parser's, this never reads past the
 * end of the line, so an empty `superseded_by:` is empty. `null` and `~` are empty too.
 */
function parseScalar(block: string, key: string): string | null {
  const m = block.match(new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*$`, "m"));
  if (!m) return null;
  const value = m[1]!.replace(/^["']|["']$/g, "");
  return value === "" || value === "null" || value === "~" ? null : value;
}

/** A list field that may also be written as a single scalar (`supersedes: 0003-foo`). */
function parseListOrScalar(block: string, key: string): string[] {
  const list = parseList(block, key);
  if (list.length > 0) return list;
  const scalar = parseScalar(block, key);
  if (scalar === null || scalar === "[]") return [];
  return [scalar];
}

export function parseDecision(filePath: string): Decision | null {
  const fm = readFrontmatter(filePath);
  if (fm === null) return null;
  const slug = basename(filePath, ".md");
  const m = slug.match(/^(\d+)-/);
  return {
    id: m ? m[1]! : "",
    slug,
    file: filePath,
    status: parseScalar(fm, "status") || "unknown",
    date: parseScalar(fm, "date"),
    supersedes: parseListOrScalar(fm, "supersedes"),
    supersededBy: parseScalar(fm, "superseded_by"),
    governs: parseList(fm, "governs"),
  };
}

/** Whether a decisions directory exists (for definitive empty states, not errors). */
export function decisionsDirExists(dir: string): boolean {
  return existsSync(dir) && statSync(dir).isDirectory();
}

/** The decisions directory that sits beside a plans directory: `<root>/specs/decisions`. */
export function decisionsDirFor(plansDir: string): string {
  return join(dirname(resolve(plansDir)), "specs", "decisions");
}

/**
 * Load every record in `dir` and run the hygiene checks. Skips README.md and
 * files starting with `_`. `governs` paths resolve against `root`, which
 * defaults to two levels above `dir` (the repo root for `specs/decisions`).
 * A missing directory is an empty result, not an error.
 */
export function loadDecisions(dir: string, root: string = resolve(dir, "..", "..")): DecisionsResult {
  const decisions: Decision[] = [];
  const warnings: string[] = [];
  if (!decisionsDirExists(dir)) return { decisions, warnings };

  const entries = readdirSync(dir)
    .filter((n) => n.endsWith(".md"))
    .filter((n) => n !== "README.md")
    .filter((n) => !n.startsWith("_"))
    .sort();

  for (const name of entries) {
    const decision = parseDecision(join(dir, name));
    if (decision === null) {
      warnings.push(`${name}: no YAML frontmatter, skipping`);
      continue;
    }
    if (!FILENAME.test(decision.slug)) {
      warnings.push(`${decision.slug}: filename is not NNNN-slug.md (four digits, then a kebab-case slug)`);
    }
    if (!(VALID_DECISION_STATUSES as readonly string[]).includes(decision.status)) {
      warnings.push(`${decision.slug}: unknown status "${decision.status}"`);
    }
    decisions.push(decision);
  }

  // Ids are unique. Two branches can each take the next number; catch it at merge.
  const byId = new Map<string, Decision[]>();
  for (const d of decisions) {
    if (!d.id) continue;
    const key = refId(d.id);
    byId.set(key, [...(byId.get(key) ?? []), d]);
  }
  for (const [id, group] of byId) {
    if (group.length > 1) {
      warnings.push(`decision id ${id} is used by ${group.length} records: ${group.map((d) => d.slug).join(", ")}`);
    }
  }
  const find = (ref: string): Decision | undefined => byId.get(refId(ref))?.[0];

  // Every governs path exists. An optional `#anchor` is ignored.
  for (const d of decisions) {
    for (const path of d.governs) {
      const file = path.split("#")[0]!;
      if (!existsSync(resolve(root, file))) {
        warnings.push(`${d.slug}: governs "${path}" which does not exist`);
      }
    }
  }

  // Supersession links both ways.
  for (const d of decisions) {
    if (d.status === "superseded") {
      if (!d.supersededBy) {
        warnings.push(`${d.slug}: status: superseded with no superseded_by`);
      } else {
        const successor = find(d.supersededBy);
        if (!successor) {
          warnings.push(`${d.slug}: superseded_by "${d.supersededBy}" which has no record`);
        } else if (!successor.supersedes.some((ref) => refId(ref) === refId(d.id))) {
          warnings.push(`${d.slug}: superseded_by ${successor.slug}, whose supersedes does not point back`);
        }
      }
    } else if (d.supersededBy) {
      warnings.push(`${d.slug}: has superseded_by but status is "${d.status}", not superseded`);
    }
    for (const ref of d.supersedes) {
      const old = find(ref);
      if (!old) {
        warnings.push(`${d.slug}: supersedes "${ref}" which has no record`);
      } else if (old.status !== "superseded" && d.status === "accepted") {
        warnings.push(`${d.slug}: supersedes ${old.slug}, which is still "${old.status}"`);
      }
    }
  }

  // Never filled with "reason not recorded": ask, or there is no record.
  for (const d of decisions) {
    if (FILLER.test(readFileSync(d.file, "utf8"))) {
      warnings.push(`${d.slug}: says "reason not recorded"; ask why the option lost, or there is no record`);
    }
  }

  // Never created as accepted: the commit that added the file (following
  // renames) must carry `proposed`. A file with no such commit yet is judged by
  // its working-tree status. Skipped outside git and in shallow clones.
  if (historyAvailable(dir)) {
    for (const d of decisions) {
      const added = statusWhenAdded(d.file);
      const createdAs = added === undefined ? d.status : added;
      if (createdAs === "accepted") {
        warnings.push(
          `${d.slug}: created as accepted; a record starts proposed and is accepted after a person reviews it`,
        );
      }
    }
  }

  return { decisions, warnings };
}

/** The one-line tally shared by `decisions` and the home dashboard. */
export function decisionsSummary(decisions: Decision[]): string {
  const count = (status: string) => decisions.filter((d) => d.status === status).length;
  return `${count("accepted")} accepted · ${count("proposed")} proposed · ${count("superseded")} superseded`;
}
