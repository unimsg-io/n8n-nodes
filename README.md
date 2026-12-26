# @unicoretech/n8n-nodes-unimsg

n8n community nodes for [Unimsg](https://app.unimsg.io), the unified inbox for WhatsApp, Telegram, Instagram, Bale, Rubika, Eitaa and website live chat.

- **Unimsg Trigger** starts a workflow when a message arrives, a delivery status changes, a contact changes, a broadcast finishes or a channel changes status.
- **Unimsg** sends and replies to messages and manages contacts, conversations and channels.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Trigger](#unimsg-trigger) · [Compatibility](#compatibility) · [Development](#development)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and install `@unicoretech/n8n-nodes-unimsg`.

## Credentials

Create a workspace API key in **Workspace Settings → API Keys** and give it only the scopes the workflow needs (table below). In n8n create a **Unimsg API** credential:

| Field    | Value                                                                                |
| -------- | ------------------------------------------------------------------------------------ |
| API Key  | `umk_live_…` or `umk_test_…`                                                         |
| Base URL | `https://app.unimsg.io/api/public/v1`, or the public API URL of your own environment |

The credential test calls `GET /channel-accounts`, so it needs `channel_accounts:read`. A key without that scope still works for the operations its scopes allow; only the test reports an error.

A key created a moment ago can answer `401` until the key projection catches up. Retry after a short delay instead of creating more keys.

## Operations

| Resource        | Operation                                                       | Scopes                                                  |
| --------------- | --------------------------------------------------------------- | ------------------------------------------------------- |
| Message         | Send, Reply                                                     | `messages:send` (Reply also reads)                      |
| Message         | Get, Get Many                                                   | `messages:read`                                         |
| Contact         | Create, Update, Delete, Create or Update, Add Tags, Remove Tags | `contacts:write` (Add/Remove Tags and Update also read) |
| Contact         | Get, Get Many                                                   | `contacts:read`                                         |
| Contact Channel | Get Many                                                        | `contacts:read`                                         |
| Contact Channel | Add, Opt In, Opt Out                                            | `contacts:write`                                        |
| Conversation    | Get, Get Many                                                   | `conversations:read`                                    |
| Conversation    | Get Messages                                                    | `conversations:read` and `messages:read`                |
| Member          | Get Many                                                        | `members:read`                                          |
| Channel Account | Get, Get Many, Get Send Budget                                  | `channel_accounts:read`                                 |

A key with a channel allowlist only sees those channel accounts. An id outside the allowlist answers `404`, and a filter naming such a channel answers `403`.

### One field for "which contact"

Every **Contact** field takes a contact ID, an email address or a phone number. An email or phone is looked up for you and must match exactly; if nothing matches, the node says so. A name is not accepted, because names are not unique.

### Sending messages

- **Channel Account** is a list of your accounts, shown with the channel name (for example "Support (WhatsApp)").
- **To** is a phone number, email, handle or contact ID. One Unimsg has not seen creates a contact.
- **Message Type** gives each type its own small form: text; image, video, audio, voice note, document, sticker and GIF (file URL and caption); location; poll; buttons; link button; list. Contact cards, events, carousels and the call/copy/phone buttons go through **Other (JSON)**. A channel that cannot carry a type refuses it, and says so in the error.
- **Reply** needs only the ID of the message you answer and your text. It sends from the same channel account to the same contact, as a reply to that message. After a Unimsg Trigger that ID is `{{ $json.id }}`.
- Every send carries an `Idempotency-Key`. By default it is built from the execution, the node and the item number, so **Retry On Fail** cannot send the same message twice. Set your own key under Options to deduplicate across executions.
- When the channel's daily limit for new contacts is full, the message is queued (`status: pending`) by default. That is not a failure. Choose **Options → If the Send Limit Is Reached → Fail Right Away** to get an error instead.

### Contacts

- **Create** has First Name, Last Name, Email and Phone on top; everything else is under Additional Fields.
- **Create or Update** takes one **Email or Phone**, updates the contact that matches exactly, and otherwise creates one. It looks at the first 500 search hits.
- **Add Tags** and **Remove Tags** read the contact, merge, and write the whole tag list back, because the API replaces tags. Two workflows tagging the same contact at the same moment can overwrite each other.
- **Get Many** pages by `offset`, because `GET /contacts` does not return a cursor.

### When something fails

Errors say what went wrong and what to do about it. The API's request ID is included when there is one; give it to support.

| You see                                                        | Meaning and fix                                                                                                            |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| This API key is not allowed to do that: it needs the `…` scope | The key lacks that scope. Edit the key in Unimsg (Workspace Settings → API Keys), or select another key in the credential. |
| The key may not use that channel account                       | The key has a channel allowlist that does not include the account.                                                         |
| Unimsg did not accept the API key                              | The key is wrong, revoked or from another workspace; or the Base URL is not your Unimsg API.                               |
| That contact (message, …) was not found                        | No such item in this workspace, or the key cannot see it. For a contact typed as an email or phone, check the spelling.    |
| Request validation failed, with `Text: …` lines                | The form has a value the API refuses; the lines name the fields as they appear on the form.                                |
| The daily limit for new contacts … is reached                  | Use Options → If the Send Limit Is Reached → Wait and Send Later.                                                          |
| Could not reach Unimsg at …                                    | The Base URL, your network or TLS is at fault; the message says which.                                                     |
| Unimsg had a problem (HTTP 5xx)                                | Not caused by the workflow. Turn on **Retry On Fail** for the node.                                                        |

With **Continue On Fail**, a failed item carries `error`, `description`, `status`, `code` and `request_id`, so a later step can branch on them.

## Unimsg Trigger

The trigger registers its own webhook endpoints through the public API when the workflow is activated (needs `webhooks:manage`) and removes them when it is deactivated.

| Event                             | Fires when                                     |
| --------------------------------- | ---------------------------------------------- |
| Message Received                  | A message arrives from a contact               |
| Message Sent                      | An outbound message is accepted by the channel |
| Message Delivered / Read / Failed | An outbound message changes status             |
| Contact Created / Updated         | A contact changes                              |
| Broadcast Completed               | A bulk send finishes                           |
| Channel Account Status Changed    | A channel account changes status               |

Output of every event is flat: the event name, then the fields of the object.

```json
{ "event": "message.created", "id": "…", "conversation_id": "…", "content": "…" }
```

Things worth knowing:

- Deliveries are signed by Svix. The trigger **always** verifies `svix-signature` against the endpoint's secret on the exact bytes received, and rejects anything older than five minutes. A delivery that fails the check is answered `401` and does not start the workflow.
- Unimsg does not put the event type in the body or headers, so the trigger registers **one endpoint per selected event** and carries the event in the URL (`?event=…`). Use the output's `event` field to branch.
- A paused or disabled endpoint **drops** events instead of queueing them.
- Svix retries a delivery that was not answered with a 2xx, so a workflow that is not idempotent should guard against a second run for the same message `id`.
- `contact.*` events have been seen with zero timestamps (`0001-01-01T00:00:00Z`). Do not rely on `created_at`/`updated_at` of those events without checking.
- Svix refuses plain `http://` and private addresses, so your n8n webhook URL must be a public `https://` URL. For a local n8n, use a tunnel or a domain and set `WEBHOOK_URL`; otherwise activation fails with “Unimsg did not accept the webhook address of this workflow”.
- The API key needs `webhooks:manage`; without it activation says so.
- **Filters → Channel Accounts** ignores events from other channel accounts. Events without a channel account always pass.

## Compatibility

Built with the `@n8n/node-cli` tool against `n8n-workflow` 3.x. The node has no runtime dependencies.

## Development

```bash
npm install
npm run dev     # n8n with the nodes in a container (needs Docker or Podman), http://localhost:5678
npm run lint
npm run build
npm test
```

### Releasing

Raise `version` in `package.json` and `package-lock.json`, describe it in `CHANGELOG.md`, and push to `main`. The Publish workflow publishes the version to npm with provenance when npm does not have it yet, then tags the commit (for example `0.2.0`). A push that keeps the version publishes nothing.

The tests run the nodes against a scripted API (`test/helpers.ts`); they do not need a Unimsg server.

## Resources

- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)
- [n8n-node tool](https://docs.n8n.io/connect/create-nodes/build-your-node/using-the-n8n-node-tool)

## Version history

See [CHANGELOG.md](CHANGELOG.md).
