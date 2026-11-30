# Technical Architecture

## 1. Architectural approach

Extend the existing Chrome/Brave Manifest V3 codebase. The previously
discussed repository context includes a background service worker,
content scripts for X/Facebook/Threads, an options page, native
integration, and a build pipeline. Treat that as context to verify---not
as permission to assume the current file tree.

Do not replace the extension shell or rewrite unrelated integrations.
Inspect the actual repository and current uncommitted changes first.

## 2. Logical modules

### Content Studio UI

Owns the weekly planner, prompt handoff, import, image queue, review
board, schedule calendar, and job history.

### Weekly Job Orchestrator

Creates and advances weekly jobs. It coordinates work but does not hold
authoritative state only in memory.

### Strategy and Prompt Builder

Converts the content strategy, quotas, voice profile, and user-confirmed
context into daily prompt packs.

### Import and Validation

Parses user-pasted ChatGPT output, validates IDs and fields, checks
quotas and quality constraints, and records warnings.

### Image Asset Manager

Imports user-downloaded image files, creates thumbnails, stores
metadata, and matches assets to post IDs.

### Review and Approval

Maintains draft versions, approval records, rejection reasons, and the
explicit approval gate.

### Schedule Planner

Creates local schedule slots, validates timezone and conflicts, and
produces a seven-day preview.

### Publishing Adapter

Two modes: 1. `x_api`: official X API with user OAuth and express
consent. 2. `x_native_handoff`: copy/download/open actions for the user
to complete manually in X.

Do not implement a third mode that scripts x.com.

### Metrics Adapter (later phase)

Retrieves metrics only through an approved official data path or user
import. Do not scrape X pages.

## 3. Provider boundaries

### ChatGPT Web adapter --- user-assisted only

Allowed: - Build prompts. - Copy prompt to clipboard. - Open ChatGPT
Web. - Accept text that the user manually copies and pastes into the
extension. - Validate the pasted result.

Not allowed in this specification: - Reading generated output from
ChatGPT DOM. - Extracting output through private/internal endpoints. -
Reading cookies, tokens, or credentials. - Bypassing rate limits or
protective measures.

### Gemini Web adapter --- user-assisted only

Allowed: - Build image prompts. - Copy prompt to clipboard. - Open
Gemini Web. - Accept downloaded image files that the user imports.

Not allowed in this specification: - Scraping Gemini page content. -
Calling undocumented/private image-generation endpoints. - Extracting
credentials or session tokens. - Bypassing safety checks, quotas, or
access controls.

### X publishing adapter

-   `x_api` uses official X API endpoints and OAuth user authorization.
-   `x_native_handoff` lets the user manually use X's native scheduler.
-   Do not script the X website, simulate hidden requests, or use
    private endpoints.
-   Do not implement automated replies, likes, follows, reposts, or DMs.

## 4. Manifest V3 runtime

The service worker is ephemeral. Chrome may terminate it after
inactivity, and global variables are lost. Therefore: - Persist every
job transition. - Register event listeners synchronously at module top
level. - Use `chrome.storage` and/or IndexedDB as the source of truth. -
Use `chrome.alarms` for scheduled wakeups, not long
`setTimeout`/`setInterval` chains. - Reconcile due jobs on startup. -
Design every step to be restartable and idempotent. - Do not rely on a
worker staying alive during long ChatGPT/Gemini user sessions.

**Important runtime limitation:** a local extension scheduler cannot
guarantee publication while Chrome is closed or the device is asleep. A
due job missed during that period must move to `needs_attention` or
`missed`; never silently publish late. A hosted scheduler would require
a separate approved backend design.

## 5. Persistence

Use the repository's existing storage abstraction if suitable.
Otherwise, select storage after auditing current code.

Suggested split: - IndexedDB: weekly jobs, post drafts, version history,
assets, schedule slots, audit events. - `chrome.storage.local`: small
settings, feature flags, last-selected account, migration version. - Do
not use `chrome.storage.sync` for images or personal journal data. - Do
not store passwords, browser cookies, or raw session tokens.

Image files should be stored using the repository's supported local
asset strategy. Define size limits and cleanup behavior after inspecting
current storage constraints.

## 6. X API scheduler design

The X create-post API creates a post for the authenticated user. Media
must be uploaded before its media ID is attached to the post. The API
documentation describes OAuth 2.0 authorization and scopes including
`tweet.write`; verify current app requirements and access before
implementation.

The create-post endpoint is not specified here as a future-scheduling
endpoint. The extension therefore keeps a local schedule queue and
invokes the create-post API when a slot becomes due.

Before implementation, verify: - Developer account and app approval. -
API access tier and current costs/limits. - OAuth flow and required
scopes. - Media upload requirements. - Whether the current account can
publish the selected media. - Token refresh and revocation behavior.

Do not place developer secrets in source code. Do not log access tokens.

## 7. Reliability and idempotency

Each schedule attempt must have: - `scheduleSlotId` - `postId` -
`attemptId` - `attemptStartedAt` - `attemptOutcome` - `platformPostId`
when confirmed

If a network timeout occurs after the request may have reached X, do not
blindly retry. Move to `needs_attention`, explain that publication
status is uncertain, and require verification before retrying. This
prevents duplicate posts.

A successful API response with a post ID is the publish confirmation. A
manually scheduled item requires explicit user confirmation after X's
native UI reports success.

## 8. Security and privacy

-   Keep personal context local by default.
-   Provide export and delete controls.
-   Do not sync personal notes or images unless explicitly designed and
    approved.
-   Do not read unrelated browser tabs.
-   Restrict content scripts to the minimum domains and permissions
    required by existing functionality.
-   Do not collect X, Google, or OpenAI credentials.
-   Treat imported AI output and filenames as untrusted data.
-   Escape text in UI rendering; never execute imported content as code.
-   Keep audit logs useful but avoid storing secrets or unnecessary
    sensitive text.

## 9. Error handling

Every stage must have: - A visible error state. - A retry action where
safe. - A preserved input/output snapshot. - A clear indication of
whether retry can create duplicates. - A route back to the last valid
stage.

Examples: - Invalid ChatGPT JSON → keep raw pasted response and allow
correction. - Missing image → keep post in image-needed state. - Wrong
image mapping → allow reassignment. - X API authorization revoked →
pause all publishing. - X API rate limit → respect the response and back
off; never bypass limits. - Browser closed at due time → mark
missed/needs attention.
