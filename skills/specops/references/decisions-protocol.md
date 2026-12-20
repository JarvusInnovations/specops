# The Decision Record Protocol

A spec says what is true now and is rewritten in place. A plan says what work will be done and freezes as a build record. Neither holds the exploring that happens before both: the options that were laid out, the reasoning that picked one, and the options that lost.

A **decision record** holds that. It is one file per question explored, in `specs/decisions/`. It is written during planning, reviewed by the human, and then frozen.

This doc defines the protocol. It is meant to be portable across projects that adopt the [specops](../SKILL.md) workflow.

## What a record is, and is not

| A decision record is | A decision record is not |
| --- | --- |
| The reasoning behind one choice | A statement of current behavior (that is the spec) |
| The options weighed, each with what it buys and costs | A description of the work (that is the plan) |
| The home of the rejected options | A general architecture log |
| Frozen once accepted | A living document |

**One home per fact.** A record never states current behavior. The spec is the source of truth for what is true now. Where a record and a spec disagree, the spec wins. The record holds only the reasoning and the rejected options. If you catch yourself writing "the system does X" in a record, move that sentence to the spec and write "we chose X because" instead.

Why this matters: without a record, a rejected option leaves no trace. A later agent reads the spec, sees the rule, thinks of the same alternative, and proposes it again. With a record, the rule links to the reasons, and the agent can see the alternative was already weighed and what it would take to reopen it.

## When to write one

Write a record when any of these is true:

- **Real alternatives were weighed, and a reasonable implementer might later propose a rejected one.** This is the main case.
- **The decision spans several specs.** No single spec can carry the reasoning.
- **The decision is not to build something.** Nothing in the code or the specs will show it otherwise.

Do not write one when:

- **There was no live alternative.** A choice nobody argued against gets no record.
- **The case is small.** One rejected option with a one-line reason goes beside the rule in the spec: "Not X, because Y." That is enough. Reach for a record only when the reasoning does not fit in that line.

One record covers one question, not one feature. A feature that raised three real questions gets three records. A feature that raised none gets none.

## Capture it in the moment

This is the most important part of the protocol. The exploring happens in conversation. If the agent does not write the record then, it does not get written.

While planning with the human:

1. **Notice the question.** The signs: the human lays out options, asks "what if we", pushes back on an approach, or you compare two designs.
2. **Check the trigger** above. If it does not apply, carry on, or add a one-line "Not X, because Y" to the spec.
3. **Draft the record as you go**, at `status: proposed`. Do it while the options and the reasons are still in the session. Do not wait for the end of planning. Do not rely on memory or on a summary after the context has been compacted.
4. **Use the human's reasons, not your own.** Record the constraints they named and the costs they cared about. If you do not know why an option lost, ask.
5. **Have the human review it.** Show them the record. They correct it. When they agree it says what was decided and why, flip it to `accepted`.

A record drafted while the conversation is live takes a few minutes. One rebuilt later from a spec diff is a guess.

## Directory layout

```
specs/
└── decisions/
    ├── 0001-queue-in-postgres.md
    ├── 0002-no-realtime-sync.md
    └── 0003-export-as-csv-only.md
```

- **Location**: `specs/decisions/`. Records sit under `specs/` because they travel with the specs they explain. They are not specs: a plan's `specs:` field never lists one, and the spec-drift auditor does not audit them against the code.
- **Filenames**: `NNNN-slug.md`. A four-digit, zero-padded sequence number, then a kebab-case slug that names the choice or the question.
- **The id** is the number. Take the highest number in the directory plus one. Two branches can take the same number; `specops decisions` warns when they meet. Renumber the one that has not merged, and fix its links.
- **No index file to maintain.** `specops decisions` lists the records from their frontmatter.

## Frontmatter schema

```yaml
---
status: accepted         # proposed | accepted | superseded
date: 2025-03-15         # the day the decision was made
supersedes: []           # records this one replaces, e.g. [0001-queue-in-redis]
superseded_by:           # the record that replaced this one; set only when superseded
governs:                 # spec files this decision shaped
  - specs/behaviors/jobs.md
---
```

Field semantics:

- **`status`**: see [Lifecycle](#lifecycle) below.
- **`date`**: the day the decision was made, `YYYY-MM-DD`.
- **`supersedes`**: the records this one replaces, each written as the filename without `.md`. Empty for most records.
- **`superseded_by`**: the record that replaced this one. Set only when `status` is `superseded`.
- **`governs`**: paths from the repo root to the spec files this decision shaped. An `#anchor` is allowed. Use `[]` for a decision that shaped no spec, which is common for a decision not to build something.

There is no `rejected` or `withdrawn` status. A record for a question that was dropped during planning is deleted from the branch before it merges. A decision not to build something is an `accepted` record whose choice is "do not build this".

## Body template

```markdown
# <NNNN>: <the choice, or the question>

## Question
What had to be decided, in one or two sentences.

## Constraints
The facts that shaped the answer. Only the ones that mattered.

## Options

### A: <name>
- **Buys:** what this option gets us.
- **Costs:** what it costs us.

### B: <name>
- **Buys:** ...
- **Costs:** ...

## Choice
Which option, and the reason it won. Then one line per rejected option: why it lost.

## Revisit if
What would have to change for this to be worth reopening.
```

Keep it short. A record is usually under a page. Write the options the way their strongest supporter would; a strawman teaches the next reader nothing.

"Revisit if" is what stops both failure modes. An agent that wants to propose a rejected option checks this section first. If nothing listed there has changed, the question stays closed. If something has, that is the opening for a new record.

## Lifecycle

```
proposed  ──►  accepted (frozen)  ──►  superseded
```

- **`proposed`**: drafted, not yet agreed. Edit it freely. It lives on the planning branch.
- **`accepted`**: the human has reviewed it. It is frozen from here on. Flip it before the build starts, and no later than the merge.
- **`superseded`**: a later record replaced it. Its body stays as it was.

**Frozen means frozen.** Once accepted, a record is never edited. The only change it ever takes is the flip to `superseded` with `superseded_by` set. A changed mind is a new record. Do not fix up an old record to match what you now think; the value of the record is that it shows what was known and decided then.

A record merges `accepted`. A `proposed` record on the integration branch means the review was skipped.

## Where it rides

The record is written first, because the decision shapes the spec and the plan.

- **On a feature branch**: the record is the first commit, as `docs(specs): record decision NNNN, <slug>`. Then the spec change, then the plan, then the code, then the closeout. See [The feature branch](plans-protocol.md#the-feature-branch).
- **On a [draft planning PR](../SKILL.md#where-in-development-specs-live-the-draft-planning-pr)**: records are the first commits, ahead of the specs they shaped. A long design arc may collect several.

## Links back

A record nobody can find from the rule is wasted. Link to it in one line from each place it shaped:

- **The spec.** Beside the governed rule or the `## Principles` entry:

  ```markdown
  Jobs are stored in the application database. Why: [0003](../decisions/0003-queue-in-postgres.md).
  ```

- **The plan.** In `## Approach`:

  ```markdown
  Decisions: [0003 queue in Postgres](../specs/decisions/0003-queue-in-postgres.md).
  ```

The link is one line. Do not copy the reasoning into the spec or the plan. The spec states the rule; the record explains it.

## Superseding a record

When a decision changes:

1. Write a new record with the next number. List the old record in `supersedes`. Its Options section should say what changed since the old record, usually something from the old record's "Revisit if".
2. In the same commit, edit the old record's frontmatter only: `status: superseded` and `superseded_by: <new record>`.
3. Change the spec, and point its link at the new record.

The spec now states the new rule. The old record still shows why the old rule once made sense. Nobody has to dig through git history to find it.

## Reading records

- **Before you propose changing a governed rule**, follow its link and read the record. If your idea is one of the rejected options, check "Revisit if". Bring it up only if something there has changed, and say what.
- **Read `accepted` records for reasoning, never for behavior.** For what the system does, read the spec.
- **Read `superseded` records only for history.** Their choice no longer holds.

## How the CLI treats records

`specops decisions` lists the records and checks them. The dashboard (`specops` with no command) shows a one-line count and the same warnings. The checks:

- every `governs` path exists;
- a `superseded` record names a successor that exists, and that successor's `supersedes` points back;
- a record that supersedes another finds it marked `superseded`;
- ids are unique;
- filenames are `NNNN-slug.md` and statuses are known.

```sh
scripts/specops decisions                     # all records, oldest first
scripts/specops decisions --status proposed   # records still waiting on review
```

To read a record, open its file.

## Worked example

During planning for background exports, the human and the agent weigh where the job queue should live. Three options come up. The human picks the database and says why. The agent drafts this while the conversation is still open:

```markdown
---
status: proposed
date: 2025-03-15
supersedes: []
superseded_by:
governs:
  - specs/behaviors/jobs.md
---

# 0003: Keep the job queue in the application database

## Question
Where do background jobs wait before a worker picks them up?

## Constraints
- One small team runs the whole system. Each new service is one more thing to patch and monitor.
- Peak load is a few hundred jobs an hour.
- A job must never be lost once the request that created it has returned.

## Options

### A: A table in the application database
- **Buys:** No new service. A job is created in the same transaction as the data it works on, so it cannot be lost or orphaned.
- **Costs:** Polling adds load to the database. Throughput tops out far below a real broker.

### B: A separate in-memory queue server
- **Buys:** High throughput. Mature worker libraries.
- **Costs:** A second service to run. A job can be enqueued for data whose transaction then rolls back. Durability needs extra setup.

### C: A hosted queue from the cloud provider
- **Buys:** Nothing to run. Scales without thought.
- **Costs:** Ties local development and tests to a cloud account. Same two-system consistency gap as B.

## Choice
A. At a few hundred jobs an hour, throughput is not the constraint; the size of the team is. Creating the job in the same transaction as its data removes a class of bug outright.

- B lost because it adds a service and a consistency gap to buy throughput we do not need.
- C lost for the same gap, plus the cost to local development.

## Revisit if
- Sustained load passes about ten thousand jobs an hour.
- Queue polling shows up as a real share of database load.
```

The human reads it, corrects the load figure, and agrees. The agent flips `status` to `accepted` and commits it as the first commit on the branch. The spec change that follows adds one line to `specs/behaviors/jobs.md`:

```markdown
Jobs are stored in the application database and created in the same transaction as the data they act on. Why: [0003](../decisions/0003-queue-in-postgres.md).
```

The plan's Approach carries one line too:

```markdown
Decisions: [0003 queue in Postgres](../specs/decisions/0003-queue-in-postgres.md).
```

A year later an agent working on the worker thinks a queue server would be cleaner. It follows the link, sees option B was weighed, checks "Revisit if", finds load is still far below the line, and drops the idea without spending the human's time on it.

Later still, load does pass the line. A new record, `0011-queue-in-a-broker.md`, lists `supersedes: [0003-queue-in-postgres]` and explains what changed. The same commit sets `status: superseded` and `superseded_by: 0011-queue-in-a-broker` on record 0003. The spec is rewritten to the new rule and its link now points at 0011.

## Quick checklist

- [ ] The trigger applies: real alternatives, or several specs, or a decision not to build
- [ ] Drafted during planning, from the conversation, at `status: proposed`
- [ ] Every option has what it buys and what it costs; every rejected option has a reason
- [ ] No sentence states current behavior
- [ ] "Revisit if" is filled in
- [ ] The human reviewed it; `status: accepted`
- [ ] `governs` lists each spec it shaped, and each of those specs links back in one line
- [ ] The plan's Approach links to it
- [ ] It is the first commit on the branch, ahead of the spec change
- [ ] `specops decisions` shows no warnings
