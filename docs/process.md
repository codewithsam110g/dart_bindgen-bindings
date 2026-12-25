# Development process

Decisions: D-03, D-04. D3 version: 2.5.1.

## D3: docs-driven development

dart_bindgen-bindings is built **docs-first**, much as TDD is tests-first. Decisions, briefs and registers are written before
the code, and the code is written to satisfy them. `docs/` is the **only shared, persistent state**. Conversations, agent
transcripts and auto-memory are ephemeral. Anything decided in a conversation (a principle, a limit, a workaround, a
trade-off) is written into `docs/` before the session ends. New directions are discussed with the user before anything
is written.

**Decisions** are kept in two files. `docs/decisions.md` is the active index: what is in force, one line each, read by
every session. `docs/decisions-log.md` is the full, append-only history with the reasons and everything superseded; it
is read by ID, when a brief cites an entry. The planner writes both in the same commit.

**Restart points.** Because continuity lives in `docs/`, the planner's session does not have to. When a brief is
merged (a numbered brief counts; a fix round or a phase does not), the planner says that this is a restart point and
that the next brief can start in a fresh session from `docs/`. The user decides whether to restart or carry on; nothing
forces it. If a fresh session could not pick the work up from `docs/`, something is missing from the docs: write it
down first.

## Roles

- **User:** product owner and final decision-maker. Tests hands-on and reports findings.
- **Planner** (the main session, on the model the user picks for it): designs, keeps `docs/` authoritative, writes briefs, reviews
  implementation diffs and verification output, reports to the user, merges. Makes small changes itself (a few files,
  no brief needed) instead of spawning an agent.
- **Implementer** (subagent `implementer`; the models below override its agent file):
  implements exactly one brief. One agent is kept for a whole milestone section, so context carries across rounds
  (small follow-ups go back to it via SendMessage). Each new section gets a fresh agent. A brief may name a different
  effort (`high` for light work); the planner passes it when spawning. The same implementer may run as its own thread
  when the user wants to watch or steer it.
- **Models in this project** (set by the user, 2026-12-22): the planner is Opus 5.6; small to mid briefs go to Sonnet
  5.6 at medium effort, big or hard ones to Opus 5.6 at low effort. The planner names the model and effort when spawning
  and in the brief's Implementer line. Another model only when the user asks for it.
- **Outside auditor and architect** (Codex, or the model the user names): audits into the git-ignored `/audit/` (taken in with
  `/d3-audit intake`), design dossiers into the git-ignored `/dossier/`. It may also make small standalone changes when
  the user asks (its `$d3-change` follows this file), never while an implementer round is open.
- **Helpers** (a small, fast model): `Explore` for searches; mechanical, checked work such as running the gate and summarising its
  output, or merge bookkeeping. Not for judgement calls or normal briefs.

## Pushback

Every role pushes back. The planner tells the user when a request is contradictory, wrong, or workable but clearly worse
than an alternative, and builds it as asked only after the user explicitly confirms with the concern on the table; the
choice and its trade-off are then recorded as a decision. The implementer raises the same about its brief under Issues /
conflicts instead of complying silently. The planner verifies implementer reports and audit findings rather than
accepting them. The outside auditor pushes back on the request itself and on the design, not only on the code.

**The planner sees the whole; the implementer has read the code.** Neither outranks the other on facts. When an
implementer deviates, stops an item or says the brief is wrong, that is a finding about the brief: the planner checks
it against the code before ruling, and where the brief was wrong, the brief is corrected and the user is told. A
planner never overrules an implementer's evidence with the brief's wording, and never answers pushback by repeating
the instruction. Whatever the two cannot settle goes to the user with both sides. Nothing in this process (shorter
reading lists, fresh planner sessions, graded findings) is a reason for any role to stay quiet.

## Sizing work

Split by weight: one brief when a milestone fits one agent; sub-milestones (M3a, M3b) for a heavy milestone; numbered
briefs (M3a-1, M3a-2) for a big sub-milestone; phases inside a brief (phase A, phase B) when one brief is truly big. The
planner proposes the split, and the user decides.

## Loop

```
plan (user + planner) → brief in docs/milestones/ → implementer builds
   → implementer report (done / verified / deviations / questions)
   → planner reviews diff, records rulings → user decides (ok / changes / new info)
   → implementer continues … → acceptance criteria verified → user review
   → merge (registers inside the merge commit) → gate on the merged result
```

## Guardrails for the implementer

The general guardrails (build only the brief, propose the rest, stop on conflict, never edit decision records or the
changelog, no git operations, no private data, verify before claiming, background-task limits) and the **report
format** are written once, in the implementer's agent file: `the D3 package's `agents/implementer.md``. They are binding here. The
planner holds an implementer to them and reads its report in that format.

This section holds only what is specific to dart_bindgen-bindings. These take precedence over the agent file where they
differ.

- **P1.** Never edit generated Dart, and never weaken a check to let a library in. A library that cannot meet the bar is reported with its reason.
- **P2.** A generator defect is reported with a minimal reproduction and fixed in the generator repository, not worked around here.
- **P3.** No home-folder paths, host names or tokens in any file, and no em dashes in documents (`test/unit/hygiene.test.ts`).

## Data

The repository is public and handles no private data. Inputs are public npm packages, named by exact version and integrity hash.

## Token budget rules for implementer agents

These are cost controls. An agent's cost grows with its context size multiplied by its number of tool calls, not with
the amount of code it writes.

1. **300-400k tokens is a soft guideline, not a cutoff.** An agent that already holds a task's context works better than
   a fresh one that has to re-read it, so it keeps going through its brief and small dependent follow-ups. Around
   300-400k the planner decides: **continue** the same agent when the next work is small and depends on its context, or
   **start a fresh agent** (a short handoff: the brief plus the last report) when it doesn't. Continuity lives in
   `docs/`, not in transcripts.
2. **Batch feedback.** Collect the user's hands-on findings into one fix round. Don't send one issue at a time.
3. **Small fixes get small agents.** A fix of a few dozen lines goes to a fresh agent (a small model is a candidate)
   with a tight brief that names the exact files to read: or the planner just makes it.
4. **Lean verification.** Targeted tests while iterating; the full suite **once**, at the end.
5. **Lean reading and reporting.** Read the decisions index, the brief, and what the brief names: the log entries it
   cites and the sections of `architecture.md` it points at. Not the whole log, not every doc. Don't re-read unchanged large files. Reports carry
   pass/fail lines and trimmed excerpts, not full output.

## Branches, worktrees and commits

- **Branches.** `dev` is the working branch and `main` moves only through the owner's merge of a pull request from `dev`, because a push to `main` releases packages (D-06)
- **Worktrees.** Each implementer works in its own git worktree, which **the planner creates from the milestone branch**
  (`git worktree add .claude/worktrees/<brief-id> -b <brief-id> <branch>`) **after committing the approved brief**, so
  the agent's tree already holds the brief.
  (The harness's own `isolation: worktree` branches from the default branch, which may lack the brief.) Git-ignored
  inputs such as test data are symlinked from the main checkout.
- **One agent at a time** by default. Parallel agents only on the user's request, in separate worktrees, with the files
  each may touch written into the briefs.
- **Commits.** The planner commits an approved brief (`Docs: <id> brief approved`), and verified work after the user's
  review (`/d3-merge`). Messages are descriptive (`M1: parser with error recovery`) with no AI attribution.
- **Merging** (`/d3-merge`): review and commit on the brief's branch; `git merge --no-ff --no-commit` from the main
  checkout; the registers below updated **inside the merge commit**; then the gate on the merged result. A failure there
  is fixed on the milestone branch before anything else merges.
- **At every merge**, in the merge commit: `CHANGELOG.md` Unreleased, `roadmap.md`'s status, `issues.md`, the brief's
  status line, any procedure in `docs/procedures/` whose steps the round changed; for an HG brief,
  its rows in `docs/hardening/findings.md`.
- **Audits** are done outside the loop, in the git-ignored `/audit/` folder, and taken in with `/d3-audit intake`: the
  planner verifies every finding and the user agrees the triage before anything enters `docs/hardening/`.
- **Nothing public without the user's explicit approval:** no publishing, upstream issues or PRs.

## Verification

- **Gate:** `pnpm typecheck && pnpm test && pnpm validate && pnpm test:toolchain`: the implementer runs it before reporting done; the planner runs it on the merged
  result. Both must pass.
- `pnpm test:pipeline` builds the three launch libraries end to end. It runs when `src/` changes; until the published generator is pinned it needs `BINDINGS_DEV_GENERATOR`.
- A changed library is built with `pnpm bindings build <name>`, and both builds must agree.
