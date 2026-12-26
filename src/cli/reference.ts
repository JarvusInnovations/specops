/**
 * Single source of truth for the CLI's identity and command catalog. The home
 * view and the generated SKILL.md command-reference region both derive from
 * COMMAND_GROUPS, so the skill doc can never drift from the implementation.
 */

export const DESCRIPTION =
  "Query the SpecOps plans DAG for the current repo — what's ready to work on, what's blocked, and the dependency graph. A thin determinism layer over a files-first plans/ workflow.";

export interface CommandRef {
  usage: string;
  summary: string;
}

export interface CommandGroup {
  group: string;
  commands: CommandRef[];
}

export const COMMAND_GROUPS: CommandGroup[] = [
  {
    group: "Plans",
    commands: [
      {
        usage: "next [--include-in-progress] [--slugs-only] [--dir <path>]",
        summary: "Plans ordered by readiness — ready (deps met, nothing awaited) first, then awaiting-external and blocked, with what unblocks the most work on top.",
      },
      {
        usage: "dag [--direction TB|LR|BT|RL] [--fence] [--include-cancelled] [--dir <path>]",
        summary: "Mermaid graph of the plans DAG, nodes styled by status, external blockers dashed.",
      },
    ],
  },
  {
    group: "Decisions",
    commands: [
      {
        usage: "decisions [--status proposed|accepted|superseded] [--dir <path>]",
        summary: "List the decision records in specs/decisions/ and check them: ids are unique, every governs path exists, each supersession links both ways, no record was created as accepted, and none says \"reason not recorded\".",
      },
    ],
  },
  {
    group: "Session",
    commands: [
      {
        usage: "setup hooks [--scope user|project] [--dir <path>]",
        summary: "Install (or repair) the SessionStart hook that loads this repo's plans dashboard at the start of every agent session. Default scope is project.",
      },
      {
        usage: "setup hooks status [--scope user|project] [--dir <path>]",
        summary: "Report where the hook is installed — both scopes unless one is named.",
      },
      {
        usage: "setup hooks uninstall [--scope user|project] [--dir <path>]",
        summary: "Remove the hook from that scope's settings file, leaving other hooks untouched.",
      },
    ],
  },
];
