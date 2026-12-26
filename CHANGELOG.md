# Changelog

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
