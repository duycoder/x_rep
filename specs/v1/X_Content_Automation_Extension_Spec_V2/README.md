# X Content Automation Extension --- Specification V2

**Status:** Product and architecture specification\
**Workflow selected:** A --- Generate → Review → Schedule\
**Target account:** `@MrdDailyX`\
**Specification date:** 2026-11-29

## 1. Product definition

Build on the existing Chrome/Brave Manifest V3 extension. Do not replace
it with a standalone application.

The extension is a weekly content-production workspace. It plans a
seven-day content batch, prepares prompts for ChatGPT Web and Gemini
Web, imports the user's generated text and images, provides a complete
review/approval experience, and schedules approved posts through a
compliant publishing path.

The intended result is that the user spends one focused session
preparing the coming week, then spends weekdays replying and interacting
rather than inventing new posts.

## 2. Selected workflow

1.  Start a Weekly Generation Job.
2.  Generate a seven-day plan with at least 10 posts per day (70 posts
    by default).
3.  Use ChatGPT Web to generate post copy and per-post image prompts.
4.  Import the generated copy into the extension.
5.  Use Gemini Web to create the images; download and import them into
    the matching posts.
6.  Review every post-image pair.
7.  Edit, regenerate, replace, approve, or reject each item.
8.  Generate and review the schedule.
9.  Explicitly confirm scheduling.
10. Publish through the official X API scheduler if configured;
    otherwise hand off to X's native scheduler manually.

**Approval is mandatory.** Generation never implies approval, and
approval never implies that a post has already been scheduled.

## 3. Content baseline

The supplied `MrdDailyX_Content_Strategy.md` is the source of truth for
the initial content strategy:

  Content type                     Share   Per day at 10 posts   Per week at 70 posts
  ------------------------------ ------- --------------------- ----------------------
  Relatable + Honest                 50%                     5                     35
  Food / Everyday Life + Humor       30%                     3                     21
  Mindset + Strong Question          20%                     2                     14

Other source requirements: - 3--6 mobile-friendly lines. - Strong
opening hook. - A natural open-ended question at the end; mandatory for
mindset posts. - Clean, relevant, emotional images; avoid text-heavy
images. - Prioritize 07:00--09:00 and 11:00--13:00 in the selected
account timezone. - Reduce generic motivational quotes, weak openings,
emoji spam, and low-value random replies. - Priority topics: pressure of
growing on X; food fails/everyday humor; money and relationships;
comfort zone and age 20s--30s; pure motivational quotes used
sparingly. - Replies are the most important current metric, followed by
views and reply/like ratio (source target: \>0.8).

Do not silently reinterpret the source strategy. Where the source does
not specify a value (for example, exact ten posting timestamps), make it
configurable and mark the decision as required.

## 4. Critical operating constraints

-   ChatGPT Web: user-driven prompt submission and manual copy/import of
    the result. Do not scrape or programmatically extract ChatGPT output
    from the page.
-   Gemini Web: user-driven prompt submission, image generation,
    download, and import. Do not depend on automated page scraping or
    hidden endpoints.
-   X website: do not script the X website to publish or schedule. Use
    the official X API for automated publishing, or hand off to X's
    native scheduler for manual scheduling.
-   No automated replies, likes, follows, reposts, or DMs in this
    product.
-   Never fabricate the user's personal experiences. First-person claims
    require user-supplied context.
-   Never mark a post as approved, scheduled, or published without the
    corresponding user action or verifiable platform result.
-   Keep all existing extension behavior and uncommitted repository
    changes intact.

See `COMPLIANCE_AND_PLATFORM_CONSTRAINTS.md`.

## 5. Package contents

  ------------------------------------------------------------------------------
  File                                       Purpose
  ------------------------------------------ -----------------------------------
  `PRODUCT_SPEC.md`                          User experience, requirements, and
                                             workflow

  `CONTENT_STRATEGY.md`                      Voice, content distribution,
                                             quality rules, and prompt format

  `ARCHITECTURE.md`                          MV3 architecture and provider
                                             boundaries

  `DATA_CONTRACTS.md`                        Entities, statuses, and JSON
                                             contracts

  `ACCEPTANCE_TESTS.md`                      Testable acceptance criteria

  `ROADMAP_AND_OPEN_DECISIONS.md`            Phases, dependencies, and owner
                                             decisions

  `COMPLIANCE_AND_PLATFORM_CONSTRAINTS.md`   Platform rules and technical limits

  `IMPLEMENTATION_AUDIT_PROMPT.md`           Prompt for an agent to inspect the
                                             current repository before coding

  `CHANGELOG.md`                             Scope and revision notes
  ------------------------------------------------------------------------------

## 6. Definition of success

A successful weekly run produces: - 70 usable post drafts by default. -
The 50/30/20 distribution. - One correctly matched image for each post,
or an explicitly approved no-image exception. - A reviewable schedule
with at least 10 planned posts per day. - No post published before
approval. - No duplicate publishing caused by retries. - A clear record
of what was imported, edited, approved, scheduled, published, rejected,
or skipped.

The specification is ready for repository audit. It is not a claim that
the current repository already implements these features.
