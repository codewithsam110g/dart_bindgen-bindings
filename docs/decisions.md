# Decisions (active index)

What is in force now, one line each. The full text of every decision, its reasons and everything it replaced are in
[decisions-log.md](decisions-log.md). This page is what every session and every implementer reads; the log is read by
ID, when a brief cites an entry.

A bare `D-NN` is a decision of this repository. The generator's decisions are cited as "generator D-NN" (D-05).

**Rules**

- IDs are `D-NN`, assigned in order and never reused or renumbered.
- **A decision's text lives in the log, once.** A row here is its one-line statement, nothing more.
- **Global** decisions bind all work: a decision is global if an implementer on an unrelated brief could break it
  without knowing it exists. Everything else is **area-scoped**: it is listed under "By area" by ID only, and reaches
  an implementer when a brief cites it.
- A decision is changed only by a new entry in the log that **supersedes** it (or *refines* it, when the new one
  narrows rather than replaces). The superseded entry stays in the log, marked; its row leaves this page.
- Deferred and Pending items stay here until they are decided, because they are open.
- Code, docs and briefs refer to decisions by ID ("per D-09"). Code comments cite only decision IDs, never brief or
  finding IDs, which are temporary.
- Implementers never edit this page or the log. They propose decisions in their report; the planner writes them after
  the user agrees, in the log and here in the same commit. `d3-check-decisions` checks that the two agree.

## Global

| ID | Decision | Date |
|----|----------|------|
| D-01 | Name **dart_bindgen-bindings**, public on GitHub. | 2026-12-20 |
| D-02 | Build tool **Apache-2.0**; each package carries its typings' licence. | 2026-12-20 |
| D-03 | Process: **D3**, per `docs/process.md`. | 2026-12-25 |
| D-04 | **No commits by implementation agents**; no AI attribution anywhere. | 2026-12-25 |
| D-05 | The **generator's D-47, D-52, D-54, D-55 and D-56 bind here** and are cited as "generator D-NN", never copied. | 2026-12-25 |
| D-06 | `dev` is the working branch; **a push to `main` releases** and needs the owner's merge. | 2026-12-25 |

## By area

<!-- Active area-scoped decisions, IDs only. The planner uses this to pick what a brief must cite. -->

| Area | Active decisions |
|------|------------------|
| config | D-07 |
| build | D-08, D-12 |
| checks | D-09, D-10 |
| release | D-11, D-13 |

## Deferred

| ID | Decision | Revisit when |
|----|----------|--------------|

## Pending

| ID | Question | Owner milestone |
|----|----------|-----------------|
