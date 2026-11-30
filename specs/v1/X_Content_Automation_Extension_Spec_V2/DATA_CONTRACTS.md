# Data Contracts

All persisted entities should be versioned. The examples below define
conceptual contracts; adapt naming and storage to the existing
repository after audit.

## 1. WeeklyJob

``` json
{
  "schemaVersion": 1,
  "id": "job_2026w49",
  "accountId": "x-account-id",
  "weekStartDate": "2026-11-30",
  "timezone": "IANA timezone",
  "targetPostsPerDay": 10,
  "days": 7,
  "status": "planning",
  "createdAt": "ISO-8601",
  "updatedAt": "ISO-8601"
}
```

Required invariants: - `days` is 7 for the standard weekly job. -
`targetPostsPerDay` is at least 10. - The timezone must be an explicit
IANA timezone. - Job IDs are stable and never reused.

## 2. PostDraft

``` json
{
  "schemaVersion": 1,
  "id": "post_2026w49_d1_01",
  "weeklyJobId": "job_2026w49",
  "dayIndex": 1,
  "category": "relatable_honest",
  "topic": "pressure_of_growing_on_x",
  "hook": "Hook text",
  "text": "Full post text",
  "personalContextIds": [],
  "imagePrompt": "Prompt text",
  "imageRole": "illustrative_ai",
  "imageAssetId": null,
  "altText": "Image description",
  "status": "text_ready",
  "approvedAt": null,
  "createdAt": "ISO-8601",
  "updatedAt": "ISO-8601"
}
```

Allowed categories: - `relatable_honest` - `food_everyday_humor` -
`mindset_question`

Allowed image roles: - `illustrative_ai` - `actual_user_photo` -
`no_image_exception`

## 3. PersonalContextItem

``` json
{
  "schemaVersion": 1,
  "id": "ctx_001",
  "type": "experience",
  "text": "User-entered factual note",
  "provenance": "user_entered",
  "allowedUse": ["first_person_claim"],
  "createdAt": "ISO-8601",
  "validUntil": null
}
```

Allowed types: - `fact` - `experience` - `preference` - `opinion` -
`weekly_note` - `boundary`

Only user-entered, user-uploaded, or user-confirmed context may support
a first-person factual claim.

## 4. ImageAsset

``` json
{
  "schemaVersion": 1,
  "id": "asset_001",
  "postId": "post_2026w49_d1_01",
  "source": "gemini_web_user_download",
  "role": "illustrative_ai",
  "mimeType": "image/jpeg",
  "fileName": "post_2026w49_d1_01.jpg",
  "createdAt": "ISO-8601",
  "altText": "Short visual description"
}
```

The image file must be validated before it is attached. The
implementation must define supported MIME types and size limits after
checking current browser and repository constraints.

## 5. ScheduleSlot

``` json
{
  "schemaVersion": 1,
  "id": "slot_001",
  "postId": "post_2026w49_d1_01",
  "scheduledAt": "ISO-8601 with offset",
  "timezone": "IANA timezone",
  "status": "planned",
  "publishingMode": "x_api",
  "platformPostId": null,
  "lastAttemptAt": null
}
```

Allowed slot statuses: - `planned` - `approved` - `queued` -
`publishing` - `scheduled` - `published` - `missed` - `failed` -
`needs_attention` - `cancelled`

`scheduled` means the platform has confirmed a future schedule or the
user has confirmed the native X scheduler handoff. A local queue alone
is `queued`.

## 6. ApprovalRecord

``` json
{
  "schemaVersion": 1,
  "id": "approval_001",
  "postId": "post_2026w49_d1_01",
  "decision": "approved",
  "approvedAt": "ISO-8601",
  "contentVersion": 2,
  "imageAssetId": "asset_001"
}
```

Approval applies to a specific content version and image asset. Any
later text or image change invalidates the approval and returns the post
to review.

## 7. AuditEvent

``` json
{
  "schemaVersion": 1,
  "id": "event_001",
  "weeklyJobId": "job_2026w49",
  "postId": "post_2026w49_d1_01",
  "eventType": "post_approved",
  "timestamp": "ISO-8601",
  "details": {
    "contentVersion": 2
  }
}
```

Do not store credentials, cookies, or tokens in audit details.

## 8. State transitions

### Post lifecycle

``` text
draft
  -> text_ready
  -> image_needed
  -> ready_for_review
  -> approved
  -> queued
  -> publishing
  -> published

ready_for_review -> rejected
approved -> ready_for_review     (if text/image changes)
queued -> needs_attention        (auth, missed time, uncertain outcome)
queued -> cancelled
```

### Weekly job lifecycle

``` text
created
  -> planning
  -> awaiting_text_import
  -> awaiting_images
  -> review
  -> approved
  -> scheduling
  -> scheduled
  -> completed

Any active state may move to paused, failed, or cancelled where appropriate.
```

A job may be `partially_scheduled` when some approved posts are
scheduled and others need attention.

## 9. Import contract

-   Every generated post must include an extension-issued `post_id`.
-   Unknown IDs must be rejected or explicitly mapped.
-   Missing IDs must not be guessed.
-   Duplicate IDs must be reported.
-   Unknown category values must be shown for correction.
-   Original imported text must be preserved.
-   Import must be transactional: either all valid records are saved, or
    the user sees exactly which records failed and can retry safely.
