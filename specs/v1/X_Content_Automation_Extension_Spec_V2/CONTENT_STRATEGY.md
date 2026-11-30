# Content Strategy and Generation Contract

## 1. Source of truth

The initial strategy is based on the user's supplied
`MrdDailyX_Content_Strategy.md`. Preserve its priorities and do not
replace them with generic social-media advice.

## 2. Content distribution

  Category                         Ratio   Daily count at 10   Weekly count at 70
  ------------------------------ ------- ------------------- --------------------
  Relatable + Honest                 50%                   5                   35
  Food / Everyday Life + Humor       30%                   3                   21
  Mindset + Strong Question          20%                   2                   14

### Priority topics

1.  Pressure of growing on X.
2.  Food fails and everyday humor.
3.  Money and relationships.
4.  Comfort zone and life in the 20s--30s.
5.  Pure motivational quotes --- use sparingly.

### Suggested seven-day rotation from the source

  Day   Main angle
  ----- ---------------------------------------
  1     Pressure when starting seriously on X
  2     Failed eating plan
  3     Comfort zone around money
  4     Morning routine / coffee
  5     Feeling when posts get low reach
  6     Simple home-cooked meal
  7     Comparing yourself to others online

This is a topic rotation, not a rigid rule that every post on a given
day must use the same topic.

## 3. Writing formula

**Strong hook (1--2 lines) → honest, humorous, or relatable development
→ natural open-ended question → relevant image.**

-   Target length: 3--6 lines.
-   Use conversational Vietnamese by default.
-   Prefer short, clear sentences and natural phrasing.
-   End with a question as the default strategy; it is mandatory for
    Mindset + Strong Question.
-   Questions should be easy to answer and invite personal sharing.
-   Vary question forms; do not repeat the same ending across the batch.
-   Keep emoji use restrained.
-   Use a strong specific opening rather than "Hôm nay mình muốn chia
    sẻ...".

## 4. Voice profile

The writing should sound: - Friendly and conversational. - Honest,
grounded, and lightly humorous. - Comfortable with ordinary details and
imperfect moments. - Reflective without sounding like a life coach. -
Personal without oversharing or pretending.

Avoid: - Generic motivational quotes. - Overly polished inspirational
language. - Repeated "AI-style" transitions and symmetrical sentence
patterns. - Excessive emoji. - Engagement bait or questions unrelated to
the post. - Claims of expertise the user has not supplied.

## 5. Personal-context grounding

The extension should provide a local Personal Context area. The user may
add: - Actual meals, drinks, coffee, or food preferences. - Real events
and routines. - Opinions and recurring thoughts. - Current projects or
experiences. - Topics the user does not want to discuss. - Temporary
notes for a specific week.

Each context item should include: - `contextId` - `text` - `type`
(`fact`, `experience`, `preference`, `opinion`, `weekly_note`,
`boundary`) - `provenance` (`user_entered`, `user_uploaded`,
`user_confirmed`) - `createdAt` - Optional `validUntil` - Optional
`allowedUse` (e.g. first-person claim, general inspiration only)

**Hard rule:** The model must not invent first-person events. If there
is no verified context for "I ate/drank/went/did/experienced...", use an
observation, general relatable situation, opinion, or hypothetical
framing instead.

A generated image must not be presented as documentary evidence of an
event that did not occur. Mark images as `illustrative_ai` or
`actual_user_photo`.

## 6. Image direction

-   One primary image per post by default.
-   Clean, relevant, emotional, simple composition.
-   Avoid text-heavy graphics and quote cards.
-   Prefer natural-looking light and plausible everyday scenes.
-   Avoid overly perfect studio lighting when the post is about ordinary
    daily life.
-   Match the image to the actual post angle.
-   Do not reuse the same image across multiple posts unless the user
    explicitly approves.
-   If the image is AI-generated, retain that provenance in the post
    record and apply any disclosure required by the chosen publishing
    path.

## 7. Quality checks

Every post must pass: 1. Category assigned and quota accounted for. 2.
Clear hook. 3. 3--6 line guidance checked. 4. Natural question ending;
mandatory for mindset. 5. No unsupported first-person claim. 6. No
private or sensitive information without explicit approval. 7. No exact
duplicate. 8. No near-duplicate with another post in the batch. 9. No
excessive or irrelevant hashtags/emojis. 10. Image prompt matches the
post. 11. Character limit checked against the connected account's
supported limit. 12. Human review and approval completed before
scheduling.

A failed check should produce a visible warning or block. Do not
silently rewrite user-approved content.

## 8. Structured ChatGPT output

The extension should ask ChatGPT to return one JSON object per daily
batch using this conceptual schema:

``` json
{
  "schema_version": "xca.posts.v1",
  "weekly_job_id": "job-id",
  "day_index": 1,
  "posts": [
    {
      "post_id": "stable-post-id",
      "category": "relatable_honest",
      "topic": "pressure_of_growing_on_x",
      "hook": "A short hook",
      "text": "Complete Vietnamese post text",
      "ending_question": "A natural question?",
      "personal_context_ids": [],
      "image_prompt": "A specific, clean visual prompt",
      "image_role": "illustrative_ai",
      "alt_text": "Short description of the image"
    }
  ]
}
```

The IDs are generated by the extension before prompting. ChatGPT must
preserve them exactly. The parser should accept valid JSON only for the
automated import path; a manual correction path is available when the
model returns malformed output.

## 9. Duplicate detection

Use a two-stage check: - Exact normalized-text match. - Near-duplicate
similarity check using an implementation selected after repository
audit.

The system should flag possible duplicates for human review, not
automatically delete them. No similarity threshold is prescribed in this
specification; define and test one before release.

## 10. Performance learning

Track: - Replies (highest priority). - Views. - Likes. - Reply/like
ratio, target \>0.8 as stated in the source strategy.

The source does not define the exact ratio formula or data availability.
A proposed working definition is `replies / likes`; confirm this before
presenting it as a KPI. Do not claim performance causality from a small
sample.
