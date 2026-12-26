import { resolve } from "node:path";
import { AxiError } from "axi-sdk-js";
import { parseFlags, type FlagSpec } from "../flags.js";
import {
  loadDecisions,
  decisionsDirExists,
  decisionsSummary,
  VALID_DECISION_STATUSES,
} from "../decisions.js";
import { renderObject, renderList, renderLines, renderHelp, renderOutput } from "../toon.js";
import { cliInvocation } from "../invocation.js";
import { collapseHome } from "./common.js";

const COMMAND = "specops decisions";
const FLAG_SPEC: FlagSpec = { value: ["dir", "status"] };

export const DECISIONS_HELP = `usage: specops decisions [decisions-dir] [flags]

Lists the decision records in specs/decisions/ and checks them. A decision
record holds the reasoning behind a choice: the options weighed and why one won.
The list is oldest first: id, slug, status, date, the specs it governs, and
what it supersedes or was superseded by.

Checks (reported under warnings):
  every governs path exists
  a superseded record names a successor that exists and whose supersedes
    points back
  record ids are unique
  a record was not created as accepted (the status in the commit that added
    it, following renames; an uncommitted file by its current status;
    skipped outside git and in shallow clones)
  a record does not say "reason not recorded"

Warnings do not change the exit code.

flags:
  --dir <path>      decisions directory (default ./specs/decisions; also positional)
  --status <status> list only proposed, accepted or superseded records
  --help

To read a record, open its file. See references/decisions-protocol.md.

examples:
  specops decisions
  specops decisions --status accepted`;

export async function decisionsCommand(args: string[]): Promise<string> {
  const { positionals, flags } = parseFlags(COMMAND, args, FLAG_SPEC);
  if (positionals.length > 1) {
    throw new AxiError(`Unexpected argument: ${positionals[1]}`, "VALIDATION_ERROR", [
      `Run \`${cliInvocation()} decisions --help\` for usage`,
    ]);
  }
  const dirFlag = flags.dir;
  const dir = resolve(typeof dirFlag === "string" ? dirFlag : (positionals[0] ?? "./specs/decisions"));
  const status = typeof flags.status === "string" ? flags.status : undefined;
  if (status !== undefined && !(VALID_DECISION_STATUSES as readonly string[]).includes(status)) {
    throw new AxiError(`Unknown status: ${status}`, "VALIDATION_ERROR", [
      `Valid statuses: ${VALID_DECISION_STATUSES.join(", ")}`,
    ]);
  }

  if (!decisionsDirExists(dir)) {
    return renderOutput([
      renderObject({ decisions: `no decisions directory at ${collapseHome(dir)}` }),
      renderHelp([
        "No records is a normal state. Write specs/decisions/0001-<slug>.md only when a discussion passes the three gates (see references/decisions-protocol.md)",
      ]),
    ]);
  }

  const { decisions, warnings } = loadDecisions(dir);
  if (decisions.length === 0 && warnings.length === 0) {
    return renderOutput([
      renderObject({ decisions: `0 decision records in ${collapseHome(dir)}` }),
      renderHelp(["Records are named NNNN-slug.md (see references/decisions-protocol.md)"]),
    ]);
  }

  const shown = status ? decisions.filter((d) => d.status === status) : decisions;
  const blocks: string[] = [renderObject({ summary: decisionsSummary(decisions) })];
  if (shown.length) {
    blocks.push(
      renderList(
        "decisions",
        shown.map((d) => ({
          id: d.id,
          slug: d.slug,
          status: d.status,
          date: d.date,
          governs: d.governs.length ? d.governs.join("; ") : "none",
          supersedes: d.supersedes.length ? d.supersedes.join("; ") : null,
          superseded_by: d.supersededBy,
        })),
      ),
    );
  } else if (status) {
    blocks.push(renderObject({ decisions: `0 records with status ${status}` }));
  }
  if (warnings.length) {
    blocks.push(renderLines("warnings", warnings));
  }
  blocks.push(renderHelp(["To read a record, open its file under specs/decisions/"]));
  return renderOutput(blocks);
}
