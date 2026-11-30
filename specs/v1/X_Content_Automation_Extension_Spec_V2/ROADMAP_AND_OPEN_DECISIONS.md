# Roadmap and Open Decisions

## 1. Implementation sequence

### Phase 0 --- Repository audit (required before code changes)

-   Inspect the current branch, working tree, uncommitted changes, and
    build/test commands.
-   Map the existing Manifest V3 architecture and Content Studio
    implementation.
-   Identify reusable storage, UI, messaging, and native integration
    modules.
-   Check existing X/Facebook/Threads content scripts for regressions
    and permission overlap.
-   Produce a requirement-to-code map and a gap report.
-   Do not overwrite or discard existing user changes.

**Exit gate:** owner approves the implementation plan.

### Phase 1 --- Weekly job and planner

-   Weekly job creation.
-   Seven-day planner.
-   Daily minimum and 50/30/20 quota calculation.
-   Topic rotation.
-   Timezone and schedule preferences.
-   Persistent job state.

### Phase 2 --- ChatGPT Web prompt handoff and text import

-   Master and daily prompt builder.
-   Stable post IDs.
-   Copy/open handoff.
-   Manual paste/import.
-   Parser, validation, and duplicate warnings.
-   Personal-context grounding.

### Phase 3 --- Gemini Web image workflow

-   Per-post image prompt queue.
-   Copy/open handoff.
-   Manual image import.
-   Image-to-post matching.
-   Asset preview, replacement, and metadata.

### Phase 4 --- Review and approval

-   Review Board.
-   Editing and version history.
-   Per-post and selected-post approval.
-   Rejection and replacement workflow.
-   Approval invalidation after content/image changes.

### Phase 5 --- Schedule and publishing

-   Seven-day schedule calendar.
-   Explicit schedule confirmation.
-   Manual X native-scheduler handoff.
-   Official X API adapter, if developer access and OAuth setup are
    approved.
-   Durable queue, alarms, idempotency, pause/resume, and failure
    recovery.

### Phase 6 --- Performance learning

-   Views, replies, likes, and reply/like ratio.
-   Weekly performance summary.
-   Topic and content-type comparisons.
-   Use evidence from actual account performance; do not infer causality
    from small samples.

## 2. MVP definition

The first usable release should include Phases 1--4 and the manual X
handoff in Phase 5.

The official X API scheduler may be implemented in the same release only
if the user has confirmed developer access, OAuth configuration, and the
required permissions. Do not block the content planning/review workflow
on API access.

## 3. Open owner decisions

  -----------------------------------------------------------------------
  ID                      Decision                Required before
  ----------------------- ----------------------- -----------------------
  OD-001                  Which IANA timezone     Phase 1
                          should the schedule     
                          use?                    

  OD-002                  What are the daily      Phase 1
                          active hours and quiet  
                          hours?                  

  OD-003                  What minimum spacing    Phase 1
                          between posts is        
                          desired?                

  OD-004                  Does the user have X    API scheduler
                          Developer access and an 
                          approved app?           

  OD-005                  Is the user willing to  API scheduler
                          configure OAuth and     
                          grant `tweet.write`?    

  OD-006                  Should one image be     Phase 3
                          mandatory for every     
                          post, or can selected   
                          posts use a no-image    
                          exception?              

  OD-007                  What account character  Phase 2
                          limit applies (standard 
                          280 or an eligible      
                          longer-post             
                          capability)?            

  OD-008                  Confirm the working     Phase 6
                          reply/like ratio        
                          formula                 
                          (`replies / likes`)     
                          before analytics        
                          reports it.             
  -----------------------------------------------------------------------

Do not invent API costs, access tiers, account entitlements, image
quotas, or schedule times. Verify them with the user or official
documentation at implementation time.

## 4. Risks and mitigations

  -----------------------------------------------------------------------
  Risk                                Mitigation
  ----------------------------------- -----------------------------------
  ChatGPT output is too large or      Daily batches of 10; stable IDs;
  malformed                           paste/import validation

  Gemini image generation takes too   Per-post queue, progress
  long                                indicators, resumable import

  AI fabricates personal events       Verified context references and
                                      first-person claim checks

  Posts sound repetitive              Topic rotation, hook/question
                                      diversity, duplicate checks

  X API access is unavailable         Manual native-scheduler handoff

  Browser closes during a due time    Mark missed; do not silently
                                      publish late

  X API request outcome is ambiguous  Needs-attention state; verify
                                      before retry

  Platform UI changes                 Do not rely on automated
                                      ChatGPT/Gemini/X page selectors

  Existing extension behavior         Repository audit, narrow changes,
  regresses                           regression tests
  -----------------------------------------------------------------------
