# Changelog

## 0.1.1

- The credential's default Base URL is now `https://app.unimsg.io/api/public/v1` (0.1.0 pointed at `unimsg.tech`).
- Source repository, homepage and docs links now point to https://github.com/unimsg-io/n8n-nodes; added the MIT LICENSE file.
- Published from GitHub Actions with an npm provenance statement.

## 0.1.0

- Unimsg Trigger: message received, sent, delivered, read and failed; contact created and updated; broadcast completed; channel account status changed. Registers one Svix endpoint per event and verifies every delivery's signature.
- Unimsg node: Message (send, get, get many), Contact (create, get, get many, update, delete, create or update, add tags, remove tags), Contact Identity (add, get many, opt in, opt out), Conversation (get, get many, get messages), Channel Account (get, get many, get send budget).
- Unimsg API credential (workspace API key and base URL).
