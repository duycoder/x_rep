# Implementation Audit Prompt --- X Content Automation Extension V2

You are acting as a senior software architect and implementation planner
for the existing X Content Automation browser extension.

## Objective

Audit the current repository against the specification package
`X_Content_Automation_Extension_Spec_V2`. The selected product workflow
is:

**A --- Generate → Review → Schedule**

Do not start by rewriting the extension. First understand the existing
implementation and report the smallest safe path to deliver the
specification.

## Source of truth

Read these files completely: - `README.md` - `PRODUCT_SPEC.md` -
`CONTENT_STRATEGY.md` - `ARCHITECTURE.md` - `DATA_CONTRACTS.md` -
`ACCEPTANCE_TESTS.md` - `ROADMAP_AND_OPEN_DECISIONS.md` -
`COMPLIANCE_AND_PLATFORM_CONSTRAINTS.md`

Also read the user's supplied `MrdDailyX_Content_Strategy.md`.

## Repository safety requirements

The previously discussed project context is: - Chrome/Brave Manifest
V3. - Existing background service worker. - Existing X/Facebook/Threads
content scripts. - Existing options page, native integration, and build
pipeline. - Working branch: `feature/content-studio`. - Existing
uncommitted changes must be preserved.

Verify all of these against the actual repository. They are context to
inspect, not permission to assume.

Mandatory: 1. Inspect `git status`, current branch, and diff before
editing. 2. Do not run `git reset`, `git clean`, destructive checkout,
or overwrite user changes. 3. Do not discard, stage, or commit unrelated
user changes. 4. Do not change the branch. 5. Do not modify global agent
or model configuration. 6. Do not alter Facebook/Threads behavior unless
a verified dependency requires it and the user approves. 7. Do not
implement undocumented/private provider endpoints.

## Required audit

Produce a requirement-to-code matrix with: - Requirement ID. - Existing
file/module. - Current behavior. - Gap. - Severity (`P0`, `P1`, `P2`). -
Minimal change. - Tests required.

Inspect: - Manifest and permissions. - Service-worker lifecycle and
message routing. - Storage abstractions and migrations. - Existing
Content Studio UI. - Existing X integration. - Native integration and
build pipeline. - Tests and lint/build commands. - Existing scheduler,
alarms, retry, and idempotency mechanisms. - Existing image/file import
support. - Existing branch changes and possible merge conflicts.

## Hard platform boundaries

-   ChatGPT Web: user-driven prompt submission and manual copy/paste
    import only. Do not scrape or programmatically extract output.
-   Gemini Web: user-driven prompt submission, manual download, and
    image import only. Do not scrape the page or use private endpoints.
-   X: do not script x.com. Use official X API with OAuth and express
    consent, or manual handoff to X native scheduler.
-   No automated replies, likes, follows, reposts, or DMs.
-   No credentials, cookies, or access tokens in source code or logs.
-   Never fabricate user experiences.
-   Approval is mandatory before scheduling.

## Deliverables for this audit turn

1.  Repository inventory.
2.  Git safety report (branch, working tree, pre-existing
    modifications).
3.  Requirement-to-code matrix.
4.  Architecture and data-flow diagram (Mermaid is acceptable).
5.  P0/P1/P2 gap list.
6.  Open decisions that block implementation.
7.  Recommended implementation phases with exact file impact.
8.  Test plan and commands to run.

Do not modify application code in this audit-only task. Do not claim a
feature exists unless the repository and tests verify it.

## After audit

Stop and present findings. Wait for explicit approval before
implementing a phase. Implement one phase at a time, preserve existing
behavior, and report exact files changed and test results.
