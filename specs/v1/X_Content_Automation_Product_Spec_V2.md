# Product Specification

## 1. Product vision

The extension helps the owner of `@MrdDailyX` prepare a week's worth of
natural, varied, personal-feeling X posts in one weekend session.

The account should read like a person with ordinary routines, thoughts,
preferences, humor, frustrations, and conversations---not like a quote
page or a generic AI content farm.

The system supports the user's authentic voice. It must not invent
events, meals, conversations, feelings, relationships, purchases, or
other personal facts.

## 2. Goals

1.  Prepare at least 10 post drafts for each of the next seven days.
2.  Apply the supplied 50/30/20 content distribution.
3.  Use ChatGPT Web for text generation through a user-driven handoff.
4.  Use Gemini Web for image generation through a user-driven handoff.
5.  Match every imported image to the intended post.
6.  Give the user a complete review and approval stage.
7.  Schedule only approved posts.
8.  Preserve job state across extension service-worker shutdowns and
    browser restarts.
9.  Keep weekday activity focused on human replies and genuine
    engagement.

## 3. Non-goals

The first release does not: - Autonomously invent personal
experiences. - Automatically read ChatGPT Web output from the page. -
Automatically operate Gemini Web or scrape its page. - Script the X
website to create or schedule posts. - Auto-reply, auto-like,
auto-follow, auto-repost, or send DMs. - Promise publishing while Chrome
is closed or the device is asleep. - Guarantee reach, views, replies, or
follower growth. - Treat AI quality scores as proof that content will
perform well.

## 4. User and operating model

**Primary user:** one account owner operating their own X account.

**Primary cadence:** one weekly generation session, normally on a
weekend.

**Default batch:** 7 days × 10 posts/day = 70 posts.

**Minimum:** 10 planned posts per day. The target may be raised in
settings. If the user rejects a draft, the system should identify the
resulting daily shortfall and offer a replacement draft before the week
is considered complete.

## 5. Main workflow

### Stage 1 --- Create weekly job

The user selects: - Week start date. - Account/profile. - Timezone. -
Daily post target (minimum 10; default 10). - Optional real-life notes
for the coming week. - Any topics to avoid or emphasize.

The system creates a unique `weeklyJobId`, calculates content quotas,
and creates the seven-day plan.

### Stage 2 --- Plan content

For a 10-post daily target, allocate 5 Relatable + Honest, 3 Food /
Everyday Life + Humor, and 2 Mindset + Strong Question posts per day.

For targets above 10, calculate the nearest whole-number allocation
using a deterministic largest-remainder method, then reconcile weekly
totals to the configured ratios.

The plan should vary topics and narrative angles across days. It must
not create ten near-identical variations of one idea.

### Stage 3 --- Generate text with ChatGPT Web

The extension creates: - One master prompt containing the content
strategy and voice rules. - Seven daily prompts of 10 posts each
(default), so the user can generate/import in manageable batches. - A
structured output contract containing post IDs, categories, copy,
source-context references, and image prompts.

The extension may copy a prompt to the clipboard and open ChatGPT Web.
The user manually submits the prompt and manually copies the resulting
output back into the extension. The extension must not scrape the
ChatGPT page or programmatically extract its output.

### Stage 4 --- Import and validate text

The user pastes the generated response into an import panel.

The parser should: - Accept the documented JSON format. - Validate
required fields and post IDs. - Detect missing or duplicated IDs. -
Check category quotas. - Check text length against the configured X
account limit. - Check 3--6 line guidance and question-ending
guidance. - Flag unsupported first-person claims. - Detect exact and
near-duplicate drafts. - Preserve the original imported text for audit
and undo.

If parsing fails, show the raw response and provide a manual
mapping/edit path. Do not silently discard content.

### Stage 5 --- Generate images with Gemini Web

For each post, the extension provides: - The post ID. - The image
prompt. - The intended visual role (illustrative or user-supplied real
photo). - The post text for context.

The user manually submits the prompt to Gemini Web, generates the image,
downloads it, and imports it into the matching post. The extension may
provide Copy Prompt, Open Gemini, and Import Image actions, but must not
scrape or automate Gemini's private interface.

Each post has one primary image by default. A user may replace it with
an actual photo or explicitly approve a no-image exception.

### Stage 6 --- Review and approval

The Review Board displays every post with: - Day and proposed time. -
Category and topic. - Full post text. - Image preview. - Image
source/type. - Validation warnings. - Personal-context references
used. - Current status.

Per-post actions: - Edit text. - Regenerate text prompt. - Replace image
prompt. - Import/replace image. - Approve. - Reject. - Mark for later. -
Restore previous version.

Batch actions: - Approve selected. - Reject selected. - Filter by
day/category/status. - Show only warnings. - Show daily quota and
remaining shortfall.

A bulk approval action must show a confirmation summary and must not
bypass visible review. Rejected posts do not count toward the daily
minimum.

### Stage 7 --- Build schedule

The scheduler proposes ten or more daily slots in the selected timezone.

The source strategy prioritizes 07:00--09:00 and 11:00--13:00. The exact
timestamps, active hours, quiet hours, and minimum spacing are
owner-configurable; do not hardcode unsupported times.

Scheduling requirements: - Spread posts across the user's configured
active window. - Give preferred windows priority where capacity
allows. - Avoid clustering posts. - Avoid scheduling in the past. -
Detect collisions and duplicate slots. - Allow manual drag/reorder or
direct time editing. - Show the full seven-day calendar before
confirmation.

### Stage 8 --- Confirm and schedule

The user must explicitly confirm: - Target X account. - Number of
approved posts. - Date range. - Timezone. - Number of posts per day. -
Publishing method. - Any posts that will be skipped.

**Publishing method A --- Official X API scheduler** - Requires a
configured X developer app, OAuth user authorization, required scopes,
and explicit consent to automated posting. - The extension stores a
durable local queue and invokes the official create-post API at the
scheduled time. - This is a local scheduler, not a claim that the
create-post API has a native future-schedule parameter. - The browser
must be running and the device awake for local alarms to execute. If the
browser is closed or the device sleeps at the due time, the post becomes
`missed`/`needs_attention`; it must not silently publish late. - A
hosted scheduler is a separate future architecture decision.

**Publishing method B --- X native scheduler handoff** - If API access
is not configured, show the approved queue with Copy Text, Download
Image, and Open X. - The user manually attaches the image and schedules
the post using X's native composer. - The extension must not automate
clicks or form entry on x.com. - The user confirms each handoff item
after X reports it scheduled. Only then may the extension mark it
`scheduled`.

### Stage 9 --- Weekday operation

During the week, the extension may show: - Today's scheduled/published
posts. - Failed or missed jobs. - A compact status summary. - Links to
the relevant X post where available.

The product does not automate engagement. Replies, likes, follows, and
conversations remain human actions.

## 6. Required screens

1.  **Dashboard:** next weekly job, job status, daily quota, schedule
    summary.
2.  **Personality & Context:** voice profile, verified facts, real-life
    notes, topics to avoid.
3.  **Weekly Planner:** seven-day content plan and category quotas.
4.  **Text Generation:** prompt builder, copy/open actions, paste/import
    panel.
5.  **Image Queue:** per-post image prompt, image import, matching
    status.
6.  **Review Board:** full preview and approval actions.
7.  **Schedule Calendar:** seven-day slots, timezone, conflicts,
    confirmation.
8.  **Publishing Setup:** X API connection/consent or manual
    native-scheduler mode.
9.  **Job History:** prior jobs, errors, retries, and audit trail.
10. **Settings:** target count, ratios, posting windows, timezone, image
    defaults, data retention.

## 7. Functional requirements

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-001                  Create a weekly job     P0
                          covering seven days     

  FR-002                  Enforce at least 10     P0
                          planned posts per day   
                          by default              

  FR-003                  Apply the 50/30/20      P0
                          content ratio           

  FR-004                  Store editable voice    P0
                          profile and verified    
                          personal context        

  FR-005                  Generate ChatGPT prompt P0
                          packs with stable post  
                          IDs                     

  FR-006                  Import and validate     P0
                          user-pasted text output 

  FR-007                  Create one Gemini image P0
                          prompt per post         

  FR-008                  Import and match image  P0
                          files to post IDs       

  FR-009                  Provide complete review P0
                          and per-post editing    

  FR-010                  Require explicit        P0
                          approval before         
                          scheduling              

  FR-011                  Generate a configurable P0
                          seven-day schedule      

  FR-012                  Support official X API  P1
                          publishing when         
                          configured              

  FR-013                  Provide manual X        P0
                          native-scheduler        
                          handoff                 

  FR-014                  Persist job state and   P0
                          support                 
                          pause/resume/retry      

  FR-015                  Prevent duplicate       P0
                          publishing after        
                          ambiguous failures      

  FR-016                  Track views, replies,   P2
                          likes, and reply/like   
                          ratio where available   

  FR-017                  Export/import a weekly  P1
                          content package         
  -----------------------------------------------------------------------

## 8. User-visible status language

Use precise statuses: - `Draft` - `Text ready` - `Image needed` -
`Ready for review` - `Approved` - `Scheduled` - `Publishing` -
`Published` - `Needs attention` - `Missed` - `Rejected` - `Skipped`

Never use `Scheduled` when an item is merely approved or queued locally.
Never use `Published` without a successful API response or verified user
confirmation.
