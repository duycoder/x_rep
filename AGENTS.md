# Project Agent Instructions

## Task routing

Classify each task as simple, medium, or complex and delegate only when it adds independent value.

### Simple tasks

Use the main GPT-6.2 Sol coordinator only for text changes, CSS adjustments, small UI fixes, typo corrections, and known localized bugs. Do not spawn agents, call Architect, or perform unnecessary codebase research.

### Medium tasks

Use at most one relevant specialist:

- `code_explorer` for unfamiliar code or execution paths.
- `docs_researcher` for APIs, dependencies, and compatibility.
- `implementer` for approved implementation work.
- `code_reviewer` for important changes when review is justified.

Do not delegate unnecessarily or repeat sequential work in separate agents.

### Complex tasks

Coordinate only the agents the task needs. Use `code_explorer` to map relevant architecture, `architect` for significant technical decisions, `docs_researcher` for external technical requirements, `implementer` for the approved plan, and `code_reviewer` for independent review of high-impact changes. Do not invoke all agents automatically.

## Escalation

Consult `architect` when two reasonable attempts fail, a bug repeatedly returns, the root cause is unclear, multiple modules are affected, a fix risks breaking existing behavior, or significant architectural trade-offs exist. Do not repeatedly retry the same failed solution.

## Token efficiency and file ownership

- Use no more than two concurrent subagents.
- Prefer targeted searches and reuse completed investigation.
- Avoid repeated full-repository scans and request concise agent reports.
- Assign one owner to each set of files. Do not have agents edit the same files concurrently.
- Do not use Astra for routine implementation or invoke Reviewer for trivial changes.
- Preserve existing user changes and avoid unrelated edits.

## Legacy code safety

This project is a Chrome/Brave Manifest V3 extension. Before changing existing behavior, trace the actual execution path, identify affected modules and dependencies, and check compatibility with platform integrations. Relevant areas include the background service worker, X content scripts, Facebook and Threads integrations, options UI, native integration, and build pipeline. Preserve existing behavior unless the request explicitly asks to change it.

## Completion

Before declaring a task complete, verify the requested functionality, inspect relevant diffs, run appropriate checks, report test results accurately, identify unresolved risks, and summarize modified files. Never claim a check passed unless it was run.
