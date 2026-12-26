# @unicoretech/n8n-nodes-unimsg

n8n community nodes for [Unimsg](https://app.unimsg.io), the unified inbox for WhatsApp, Telegram, Instagram, Bale, Rubika, Eitaa and website live chat.

- **Unimsg Trigger** starts a workflow when a message arrives, a delivery status changes, a contact changes, a broadcast finishes or a channel changes status.
- **Unimsg** sends messages and manages contacts, channel identities, conversations and channel accounts.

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

| Resource         | Operation                                                       | Scopes                                                  |
| ---------------- | --------------------------------------------------------------- | ------------------------------------------------------- |
| Message          | Send                                                            | `messages:send`                                         |
| Message          | Get, Get Many                                                   | `messages:read`                                         |
| Contact          | Create, Update, Delete, Create or Update, Add Tags, Remove Tags | `contacts:write` (Add/Remove Tags and Update also read) |
| Contact          | Get, Get Many                                                   | `contacts:read`                                         |
| Contact Identity | Get Many                                                        | `contacts:read`                                         |
| Contact Identity | Add, Opt In, Opt Out                                            | `contacts:write`                                        |
| Conversation     | Get, Get Many                                                   | `conversations:read`                                    |
| Conversation     | Get Messages                                                    | `conversations:read` and `messages:read`                |
| Channel Account  | Get, Get Many, Get Send Budget                                  | `channel_accounts:read`                                 |

A key with a channel allowlist only sees those channel accounts. An id outside the allowlist answers `404`, and a filter naming such a channel answers `403`.

### Sending messages

- **Recipient** is a contact ID or a raw channel identifier (phone number, email or handle). An identifier Unimsg has not seen creates a contact.
- **Message Type** covers text, media (`image`, `video`, `audio`, `voice`, `document`, `sticker`, `gif`) and structured types (`location`, `contact`, `event`, `poll`, `buttons`, `list`, `cta_*`, `request_phone`, `carousel`). Structured types take a JSON **Metadata** object that Unimsg validates against the channel's schema. A channel that cannot carry a type refuses it.
- Every send carries an `Idempotency-Key`. By default it is built from the execution, the node and the item number, so **Retry On Fail** cannot send the same message twice. Set your own key under Additional Fields to deduplicate across executions.
- A `202` answer means the channel's cold-contact budget is full and the message is queued (`status: pending`, `scheduled_for` set). It is not a failure. Use **On Cold-Contact Limit → Fail Immediately** to get an error instead.

### Contacts

- **Add Tags** and **Remove Tags** read the contact, merge, and write the whole tag list back, because the API replaces tags. Two workflows tagging the same contact at the same moment can overwrite each other.
- **Create or Update** searches for the email or phone, then updates the contact that matches exactly, otherwise creates one. It looks at the first 500 search hits.
- **Get Many** pages by `offset`, because `GET /contacts` does not return a cursor.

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

Output of every event:

```json
{ "event": "message.created", "svix_id": "msg_…", "data": { "…": "the public API object" } }
```

Things worth knowing:

- Deliveries are signed by Svix. The trigger **always** verifies `svix-signature` against the endpoint's secret on the exact bytes received, and rejects anything older than five minutes. A delivery that fails the check is answered `401` and does not start the workflow.
- Unimsg does not put the event type in the body or headers, so the trigger registers **one endpoint per selected event** and carries the event in the URL (`?event=…`). Use the output's `event` field to branch.
- A paused or disabled endpoint **drops** events instead of queueing them.
- Retries reuse the same `svix_id`; deduplicate on it if your workflow is not idempotent.
- `contact.*` events have been seen with zero timestamps (`0001-01-01T00:00:00Z`). Do not rely on `created_at`/`updated_at` of those events without checking.
- Svix refuses plain `http://` and private addresses, so your n8n webhook URL must be a public `https://` URL.
- **Only channel accounts** (option) ignores events from other channel accounts. Events without a channel account always pass.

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

The tests run the nodes against a scripted API (`test/helpers.ts`); they do not need a Unimsg server.

## Resources

- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)
- [n8n-node tool](https://docs.n8n.io/connect/create-nodes/build-your-node/using-the-n8n-node-tool)

## Version history

See [CHANGELOG.md](CHANGELOG.md).
