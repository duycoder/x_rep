# Compliance and Platform Constraints

**Purpose:** record implementation constraints that materially affect
the chosen Generate → Review → Schedule workflow. This is an engineering
specification, not legal advice. Re-check official terms and API
documentation before release.

## 1. ChatGPT Web

OpenAI's current Terms of Use prohibit automatically or programmatically
extracting data or Output, and say users must not represent Output as
human-generated when it was not.

Therefore, this specification supports a user-driven Web handoff: 1.
Extension builds the prompt. 2. User copies it and submits it in ChatGPT
Web. 3. User copies the result. 4. User pastes the result into the
extension. 5. Extension validates the pasted content.

Do not implement DOM scraping, private endpoints, session extraction, or
automatic output harvesting from ChatGPT Web.

Reference: https://openai.com/policies/terms-of-use/

## 2. Gemini Web

Use the same conservative user-driven model: 1. Extension creates the
per-post image prompt. 2. User copies/submits it in Gemini Web. 3. User
downloads the generated image. 4. User imports the image into the
matching post.

Do not implement page scraping, undocumented endpoints, credential
extraction, or safety/quota bypasses. Re-check the applicable Google
Terms and Gemini Apps user guidelines before any future integration
changes. Avoid automated or repetitive promotional/spam content.

References: - https://policies.google.com/terms -
https://support.google.com/gemini/answer/18481641

## 3. X website and X API

X's Automation Rules explicitly warn against non-API-based automation
such as scripting the X website; this may result in permanent account
suspension.

Therefore: - No content script that automates x.com composer fields or
schedule controls. - No hidden network requests or private endpoints. -
No simulated clicks or form submissions to schedule posts. - Use
official X API for automated publishing, or let the user schedule
manually in X's native composer.

X's official Help Center documents native scheduling through the desktop
composer calendar control.

References: - https://help.x.com/en/rules-and-policies/x-automation -
https://help.x.com/en/using-x/how-to-post

## 4. Official X API publishing

The official create-post endpoint is `POST /2/tweets`. The documentation
describes creating a post for the authenticated user and attaching media
IDs after media upload. It documents OAuth 2.0 authorization and scopes
including `tweet.write`.

The create-post page does not document a future `scheduled_at` field.
The proposed extension scheduler therefore invokes the create-post
endpoint when a local schedule slot becomes due; it must not claim the
endpoint itself is a native future-scheduling API.

Before implementing: - Verify developer account/app approval. - Verify
current access tier, costs, rate limits, and media upload rules. - Use
OAuth user authorization and the minimum required scopes. - Obtain
explicit consent for automated posts. - Provide a visible pause/revoke
control. - Stop publishing when authorization is revoked.

X's rules allow certain automated posts for entertainment,
informational, or novelty purposes when all other rules are followed.
They prohibit spammy, duplicative, or otherwise prohibited content. They
require clear disclosure of automated actions, express consent, and an
opt-out path for automated actions through a user's account.

Do not automate replies, mentions, likes, follows, or DMs in this
product.

References: - https://docs.x.com/x-api/posts/create-post -
https://help.x.com/en/rules-and-policies/x-automation -
https://help.x.com/en/rules-and-policies/authenticity

## 5. AI-generated images

Retain image provenance. If the official X API publishing path exposes
the `made_with_ai` field for the post, use it when the post contains
AI-generated media and disclosure is applicable. Do not suppress a
required disclosure.

Reference: https://docs.x.com/x-api/posts/create-post

## 6. Manifest V3 runtime

Chrome may terminate an extension service worker after inactivity.
Global variables are lost when it shuts down. Persist job state and use
the supported alarms/storage APIs; do not depend on a long-lived
background process.

A browser extension's local scheduler cannot guarantee execution while
Chrome is closed or the device is asleep. Missed jobs require user
attention.

Reference:
https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle/

## 7. X content quality and spam safeguards

The 10-post/day target is the user's content-production target, not a
guarantee that the platform will treat any posting pattern as safe. X
may enforce against duplicative, spammy, irrelevant, or manipulative
activity.

Required safeguards: - No identical or near-identical batch posts. - No
automated trending-topic manipulation. - No bulk unsolicited replies or
mentions. - No metric inflation. - No automated engagement actions. -
Keep every post relevant to the account's stated themes. - Human review
is mandatory.

## 8. Transparency and authenticity

A natural, conversational writing style is a style requirement, not
permission to invent real-life events or falsely claim that AI-generated
output was produced without AI assistance.

The extension must: - Ground first-person claims in user-confirmed
context. - Preserve AI image provenance. - Avoid synthetic images that
falsely document an event. - Avoid misleading claims about authorship or
identity.
