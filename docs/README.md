# dart_bindgen-bindings documentation

`docs/` is the **source of truth** for dart_bindgen-bindings's design. Code follows the docs. When they disagree, it is
raised and resolved, then the docs are updated first.

Start here:

1. [architecture.md](architecture.md): the system overview
2. [decisions.md](decisions.md): the decisions in force (D-NN), one line each, plus deferred and pending items;
   [decisions-log.md](decisions-log.md) is the full history with the reasons, read by ID
3. [roadmap.md](roadmap.md): milestones and their status
4. [process.md](process.md): how work is planned, implemented and reviewed

Detail:

- [design.md](design.md): how a build works, step by step, and what the libraries taught
- [milestones/](milestones/): implementation briefs (one per round; fix rounds are `<id>-fixN.md`)
- [issues.md](issues.md): the issues log (I-NN): problems found in hands-on testing or released builds
- [procedures/](procedures/README.md): step-by-step operational procedures (setup, gated commands, deploy, rollback)
- `../CHANGELOG.md`: user-visible changes, updated at every merge
