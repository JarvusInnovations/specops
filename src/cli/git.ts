import { execFileSync } from "node:child_process";
import { basename, dirname } from "node:path";

/**
 * Recency of plan completions, derived from git history — not commit messages.
 *
 * The caller passes the slugs of plans that are **currently** `done` (from the
 * parsed frontmatter). Restricting to those is what makes this both correct and
 * cheap: a plan that cycled `done → open` isn't in the set, so it can't show up;
 * and for any plan that *is* currently done, its newest status-changing commit
 * must be the one that set it to done (a later commit moving it off done would
 * mean it isn't currently done). We confirm "became done" (vs "left done") by
 * reading the `+` side of the diff, which the pickaxe alone can't distinguish.
 *
 * One `git log` scoped to just those files, filtered to status-changing commits
 * (`-G status:`) with zero-context patches (`-U0`), newest-first. We record the
 * first `+status: done` seen per slug and stop once we have `limit` of them.
 *
 * Best-effort: any failure (not a git repo, git missing, shallow clone, no
 * matches) yields `[]` so the home view / SessionStart hook never breaks.
 */
export interface DoneEntry {
  slug: string;
  /** Committer date of the commit that set it done, `YYYY-MM-DD`. */
  date: string;
  commit: string;
}

const UNIT = "\x1f"; // record separator prefixing each commit's --format line

export function recentlyDone(plansDir: string, doneSlugs: string[], limit: number): DoneEntry[] {
  if (doneSlugs.length === 0 || limit <= 0) return [];

  let out: string;
  try {
    out = execFileSync(
      "git",
      [
        "log",
        "-p",
        "-U0",
        "--no-color",
        "-G",
        "status:",
        `--format=${UNIT}%H %cs`,
        "--",
        ...doneSlugs.map((s) => `${s}.md`),
      ],
      {
        cwd: plansDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 32 * 1024 * 1024,
      },
    );
  } catch {
    return [];
  }

  const wanted = new Set(doneSlugs);
  const seen = new Set<string>();
  const results: DoneEntry[] = [];

  let commit = "";
  let date = "";
  let file: string | undefined;

  for (const line of out.split("\n")) {
    if (line.startsWith(UNIT)) {
      const sp = line.indexOf(" ");
      commit = line.slice(1, sp);
      date = line.slice(sp + 1).trim();
      file = undefined;
      continue;
    }
    if (line.startsWith("+++ ")) {
      const m = line.match(/([^/\s]+)\.md/);
      file = m ? m[1] : undefined;
      continue;
    }
    if (line.startsWith("--- ")) continue;
    if (
      file &&
      !seen.has(file) &&
      wanted.has(file) &&
      /^\+status:\s*done\b/.test(line)
    ) {
      seen.add(file);
      results.push({ slug: file, date, commit });
      if (results.length >= limit) break;
    }
  }

  return results;
}

/**
 * Whether git can answer history questions about `dir`: inside a work tree and
 * not a shallow clone. A shallow clone makes the oldest commit it has look like
 * the one that added every file, so history checks are skipped there.
 */
export function historyAvailable(dir: string): boolean {
  try {
    const out = execFileSync("git", ["rev-parse", "--is-inside-work-tree", "--is-shallow-repository"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const [inside, shallow] = out.trim().split("\n");
    return inside === "true" && shallow === "false";
  } catch {
    return false;
  }
}

/**
 * The `status:` a file had in the commit that first added it, following
 * renames. Returns `undefined` when git has no commit that adds the file (it is
 * untracked or only staged), and `null` when the added version had no status
 * line. Callers check `historyAvailable` first; any git failure is `undefined`.
 */
export function statusWhenAdded(file: string): string | null | undefined {
  let out: string;
  try {
    out = execFileSync(
      "git",
      ["log", "--follow", "--diff-filter=A", "-p", "-U0", "--no-color", `--format=${UNIT}%H`, "--", basename(file)],
      {
        cwd: dirname(file),
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 8 * 1024 * 1024,
      },
    );
  } catch {
    return undefined;
  }
  // Newest first: the last commit block is the original add.
  const blocks = out.split(UNIT).filter((b) => b.trim() !== "");
  const first = blocks[blocks.length - 1];
  if (first === undefined) return undefined;
  const m = first.match(/^\+status:[ \t]*["']?([^"'\s#]*)/m);
  return m ? m[1]! : null;
}
