# Changelog --- Specification V2

## 2026-11-29 --- Initial V2 specification

Created a new specification package for the selected workflow A:
Generate → Review → Schedule.

### Product decisions captured

-   Weekly default batch: 70 posts, 10 per day.
-   Daily and weekly category distribution: 50% Relatable + Honest, 30%
    Food / Everyday Life + Humor, 20% Mindset + Strong Question.
-   ChatGPT Web and Gemini Web are user-assisted handoffs with manual
    import.
-   Full review and explicit approval are mandatory.
-   Scheduling uses official X API when configured; otherwise the user
    uses X's native scheduler manually.
-   No automated replies, likes, follows, reposts, or DMs.

### Technical clarifications

-   Designed for the existing Manifest V3 extension, subject to
    repository audit.
-   Persist state because MV3 service workers are ephemeral.
-   Added idempotency and ambiguous-publish recovery requirements.
-   Added a browser-running/device-awake limitation for local
    scheduling.
-   Added compliance boundaries against scripting X and programmatic
    extraction of ChatGPT Web output.

### Not claimed

-   No claim that current repository code already satisfies this
    specification.
-   No claim that X API access is available or affordable for the user's
    account.
-   No claim that exact posting times, timezone, API tier, or image
    limits are already decided.
