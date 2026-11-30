# Acceptance Tests

## 1. Weekly plan and quotas

  -----------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  AT-001                  Create a default weekly 7 days and 70 planned
                          job                     post slots

  AT-002                  Inspect one day at      5 relatable, 3
                          target 10               food/everyday, 2
                                                  mindset

  AT-003                  Inspect the full week   35 / 21 / 14 category
                                                  totals

  AT-004                  Set target below 10     Validation blocks save

  AT-005                  Set target above 10     Whole-number quotas are
                                                  calculated
                                                  deterministically and
                                                  weekly totals reconcile

  AT-006                  Reject a post           Daily quota shows a
                                                  shortfall until
                                                  replacement or explicit
                                                  skip
  -----------------------------------------------------------------------

## 2. Personal voice and grounding

  -----------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  AT-010                  Generate first-person   Flag as unsupported; do
                          post with no supporting not approve
                          context                 automatically

  AT-011                  Generate first-person   Show the context
                          post with               reference used
                          user-confirmed context  

  AT-012                  Add a topic boundary    Prompt builder excludes
                                                  that topic

  AT-013                  Generate mindset        A natural question
                          content                 ending is required

  AT-014                  Generate ordinary post  Question ending is
                                                  preferred by strategy;
                                                  flag missing ending for
                                                  review

  AT-015                  Generate a batch        Avoid repeated hooks,
                                                  identical endings, and
                                                  near-duplicate text
  -----------------------------------------------------------------------

## 3. ChatGPT prompt and import

  -----------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  AT-020                  Create daily prompt     Stable extension-issued
                          pack                    IDs are included

  AT-021                  Copy prompt and open    Prompt is copied and
                          ChatGPT                 ChatGPT opens; no page
                                                  scraping occurs

  AT-022                  Paste valid JSON        Posts import with
                                                  correct IDs and
                                                  categories

  AT-023                  Paste malformed JSON    Raw response is
                                                  preserved and
                                                  correction path is
                                                  shown

  AT-024                  Paste duplicate IDs     Import reports
                                                  duplicates; no silent
                                                  overwrite

  AT-025                  Paste unknown IDs       Import rejects or asks
                                                  for explicit mapping
  -----------------------------------------------------------------------

## 4. Gemini image queue

  -----------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  AT-030                  Open image queue        Every post needing an
                                                  image has a prompt

  AT-031                  Copy image prompt and   Prompt is copied and
                          open Gemini             Gemini opens; no
                                                  automated page
                                                  interaction occurs

  AT-032                  Import an image         User can assign it to a
                                                  specific post ID

  AT-033                  Assign an image to the  User can reassign it
                          wrong post              before approval

  AT-034                  No image exists         Post remains
                                                  image-needed unless
                                                  no-image exception is
                                                  explicitly approved

  AT-035                  Replace an image after  Approval is invalidated
                          approval                and post returns to
                                                  review
  -----------------------------------------------------------------------

## 5. Review and approval

  -----------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  AT-040                  Open Review Board       Text, image, category,
                                                  date, warnings, and
                                                  context references are
                                                  visible

  AT-041                  Edit approved text      Approval is invalidated

  AT-042                  Approve one post        Only that post becomes
                                                  approved

  AT-043                  Approve selected posts  Confirmation summary is
                                                  shown before applying

  AT-044                  Reject a post           It cannot enter the
                                                  publishing queue

  AT-045                  Schedule before         Blocked
                          approval                
  -----------------------------------------------------------------------

## 6. Scheduling and publishing

  ------------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- ------------------------
  AT-050                  Build schedule          Timezone and all seven
                                                  days are visible

  AT-051                  Preferred windows are   Scheduler gives
                          configured              07:00--09:00 and
                                                  11:00--13:00 priority
                                                  where capacity allows

  AT-052                  Slot is in the past     Validation blocks it

  AT-053                  X API is not configured Manual native-scheduler
                                                  handoff is available

  AT-054                  X API is configured     User sees account,
                                                  scope, and explicit
                                                  automated-post consent
                                                  before enabling

  AT-055                  API returns a confirmed Item becomes published
                          post ID                 

  AT-056                  API request times out   Item becomes
                          ambiguously             needs_attention; no
                                                  blind retry

  AT-057                  Browser is closed at    Item is marked
                          due time                missed/needs_attention
                                                  after next startup; no
                                                  silent late publish

  AT-058                  User pauses scheduler   No new API publish
                                                  attempt starts

  AT-059                  User revokes            Publishing pauses and
                          authorization           requires reconnection

  AT-060                  Same job is resumed     Previously confirmed
                                                  posts are not sent again
  ------------------------------------------------------------------------

## 7. Platform safety

  -----------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  AT-070                  User attempts to enable Feature is not present
                          X website scripting     

  AT-071                  User attempts to enable Feature is not present
                          automated               
                          replies/likes/follows   

  AT-072                  Imported content        Rendered as inert text
                          contains code-like text 

  AT-073                  ChatGPT/Gemini page is  Extension does not read
                          open                    unrelated page content

  AT-074                  User disables           Future automated
                          automation consent      publishing stops
                                                  promptly
  -----------------------------------------------------------------------

## 8. Manifest V3 resilience

  -----------------------------------------------------------------------
  ID                      Scenario                Expected result
  ----------------------- ----------------------- -----------------------
  AT-080                  Service worker is       Job resumes from
                          terminated mid-job      persisted state

  AT-081                  Browser restarts        Job and schedule state
                                                  are recovered

  AT-082                  Alarm is missing after  Reconciliation
                          restart                 recreates eligible
                                                  alarms

  AT-083                  A step is retried       Idempotency prevents
                                                  duplicate import or
                                                  publishing

  AT-084                  Storage write fails     User sees a blocking
                                                  error; job is not
                                                  marked complete
  -----------------------------------------------------------------------

## 9. Release gate

Release is blocked if: - Any post can be scheduled without approval. -
An unapproved or rejected post can be published. - A retry can silently
duplicate a post. - The extension scripts the X website. - ChatGPT
output is automatically extracted from the web page. - Job state is held
only in service-worker memory. - The UI claims a post is
scheduled/published without confirmation. - Existing X/Facebook/Threads
behavior is broken.
