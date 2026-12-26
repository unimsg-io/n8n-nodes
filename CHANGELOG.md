# Changelog

## 0.2.1

Clearer errors everywhere.

- A failed request now says what went wrong and what to do, instead of n8n's generic "Forbidden - perhaps check your credentials?". The 0.2.0 node did not read the API's error body when it ran inside n8n.
- A missing scope names the scope the failing call needs (for example `contacts:read`); a channel allowlist, a wrong or revoked key, a missing item, a full daily limit, a disconnected channel, an unreachable recipient, plan limits and rate limits each have their own message and fix.
- Validation errors list the fields by the names on the form (`File URL: …`).
- A wrong Base URL, no network, a timeout or a TLS problem is reported as "Could not reach Unimsg at …" with the likely cause; a 5xx suggests Retry On Fail.
- The API's request ID is included for support.
- Unimsg Trigger: a refused webhook address (not public https, such as a local n8n) explains what to set (`WEBHOOK_URL`).
- Continue On Fail items carry `error`, `description`, `status`, `code` and `request_id`.
- Form messages use the labels of the form ("File URL is required").

## 0.2.0

Simpler to use. **Existing 0.1.x workflows need a look**: several parameters were renamed or reshaped.

- **One "Contact" field** for every operation: a contact ID, an email address or a phone number.
- **Message → Send** has a small form per type (text, media, location, poll, buttons, link button, list) instead of a JSON box; contact cards, events, carousels and call/copy/phone buttons stay under Other (JSON). Channel accounts show the channel name, and Options hold the idempotency key, reply-to, send-limit behaviour and wait time.
- New **Message → Reply**: only the message ID and your text.
- Contact: First Name and Last Name on top; **Create or Update** takes one Email or Phone; Get Many has a Search field.
- Contact Identity is now **Contact Channel**: add by channel name, opt in or out by the phone, email or handle.
- New resource **Member** (Get Many).
- Unimsg Trigger: "Trigger On" and "Filters"; the output is flat (`{{ $json.content }}`, no `data` or `svix_id`).

## 0.1.2

- The nodes and the credential now use the Unimsg brand mark (SVG, with light and dark variants) instead of a placeholder icon.

## 0.1.1

- The credential's default Base URL is now `https://app.unimsg.io/api/public/v1` (0.1.0 pointed at `unimsg.tech`).
- Source repository, homepage and docs links now point to https://github.com/unimsg-io/n8n-nodes; added the MIT LICENSE file.
- Published from GitHub Actions with an npm provenance statement.

## 0.1.0

- Unimsg Trigger: message received, sent, delivered, read and failed; contact created and updated; broadcast completed; channel account status changed. Registers one Svix endpoint per event and verifies every delivery's signature.
- Unimsg node: Message (send, get, get many), Contact (create, get, get many, update, delete, create or update, add tags, remove tags), Contact Identity (add, get many, opt in, opt out), Conversation (get, get many, get messages), Channel Account (get, get many, get send budget).
- Unimsg API credential (workspace API key and base URL).
