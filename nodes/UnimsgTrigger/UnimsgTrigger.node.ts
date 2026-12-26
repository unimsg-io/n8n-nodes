import type {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	channelName,
	unimsgApiRequest,
	unimsgApiRequestAllItems,
} from '../Unimsg/GenericFunctions';
import { verifySvixSignature } from './svix';

interface StoredEndpoint {
	id: string;
	secret: string;
}

interface StaticData extends IDataObject {
	endpoints?: Record<string, StoredEndpoint>;
}

/** Event catalog of the public API (`webhook.ExposedEventTypes` in the unimsg core service). */
const EVENT_OPTIONS: INodePropertyOptions[] = [
	{
		name: 'Broadcast Completed',
		value: 'message_batch.completed',
		description: 'A bulk send finished',
	},
	{
		name: 'Channel Account Status Changed',
		value: 'channel_account.status_changed',
		description: 'A channel account connected, disconnected or changed status',
	},
	{ name: 'Contact Created', value: 'contact.created', description: 'A contact was created' },
	{ name: 'Contact Updated', value: 'contact.updated', description: 'A contact was updated' },
	{
		name: 'Message Delivered',
		value: 'message.delivered',
		description: 'An outbound message was delivered',
	},
	{ name: 'Message Failed', value: 'message.failed', description: 'An outbound message failed' },
	{
		name: 'Message Read',
		value: 'message.read',
		description: 'An outbound message was read',
	},
	{
		name: 'Message Received',
		value: 'message.created',
		description: 'A message arrived from a contact',
	},
	{
		name: 'Message Sent',
		value: 'message.sent',
		description: 'An outbound message was accepted by the channel',
	},
];

/**
 * Svix puts no event type in the body or headers, so every event gets its own endpoint and
 * the URL carries the event name back to us.
 */
export function endpointUrl(webhookUrl: string, event: string): string {
	return `${webhookUrl}?event=${encodeURIComponent(event)}`;
}

/**
 * Unimsg refuses non-public or non-https webhook addresses with a 400/422 on registration
 * (code `validation_failed`, with no details). Other refusals are not about the address.
 */
function isRejectedAddress(error: unknown): boolean {
	if (!(error instanceof NodeApiError)) return false;
	const status = Number(error.httpCode);
	const code = error.context?.unimsgCode;
	return (status === 400 || status === 422) && (code === undefined || code === 'validation_failed');
}

function isNotFound(error: unknown): boolean {
	return error instanceof NodeApiError && Number(error.httpCode) === 404;
}

export class UnimsgTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Unimsg Trigger',
		name: 'unimsgTrigger',
		icon: {
			light: 'file:../Unimsg/unimsg.svg',
			dark: 'file:../Unimsg/unimsg.dark.svg',
		},
		group: ['trigger'],
		version: 1,
		subtitle: '={{ $parameter["events"].join(", ") }}',
		description: 'Starts a workflow when something happens in Unimsg',
		defaults: { name: 'Unimsg Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'unimsgApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['message.created'],
				options: EVENT_OPTIONS,
				description: 'What starts the workflow. The API key needs the webhooks:manage scope.',
			},
			{
				displayName: 'Filters',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				options: [
					{
						displayName: 'Channel Account Names or IDs',
						name: 'channelAccountIds',
						type: 'multiOptions',
						typeOptions: { loadOptionsMethod: 'getChannelAccounts' },
						default: [],
						description:
							'Only run for these channel accounts. Contact events have no channel account and always run. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getChannelAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const accounts = await unimsgApiRequestAllItems.call(this, '/channel-accounts');
				return accounts.map((account) => ({
					name: `${account.name as string} (${channelName(account.channel_type)})`,
					value: account.id as string,
				}));
			},
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const stored = (this.getWorkflowStaticData('node') as StaticData).endpoints;
				const events = this.getNodeParameter('events') as string[];
				if (!stored) return false;
				if (Object.keys(stored).some((event) => !events.includes(event))) return false;

				const webhookUrl = this.getNodeWebhookUrl('default') as string;
				const remote = (await unimsgApiRequest.call(this, 'GET', '/webhooks/endpoints'))
					.items as IDataObject[];

				return events.every((event) => {
					const endpoint = stored[event];
					const match = endpoint && remote.find((r) => r.id === endpoint.id);
					return Boolean(
						match && match.url === endpointUrl(webhookUrl, event) && match.disabled !== true,
					);
				});
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as StaticData;
				const events = this.getNodeParameter('events') as string[];
				const webhookUrl = this.getNodeWebhookUrl('default') as string;
				if (events.length === 0) {
					throw new NodeOperationError(this.getNode(), 'Select at least one event');
				}

				// Anything left over from a previous activation is replaced, never duplicated.
				await removeEndpoints.call(this, data);

				const created: Record<string, StoredEndpoint> = {};
				try {
					for (const event of events) {
						const endpoint = await unimsgApiRequest.call(this, 'POST', '/webhooks/endpoints', {
							url: endpointUrl(webhookUrl, event),
							description: `n8n: ${this.getWorkflow().name ?? this.getWorkflow().id} (${event})`,
							event_types: [event],
						});
						const id = endpoint.id as string;
						// Recorded before the secret call, so a failure there is still rolled back.
						created[event] = { id, secret: '' };
						const secret = await unimsgApiRequest.call(
							this,
							'GET',
							`/webhooks/endpoints/${encodeURIComponent(id)}/secret`,
						);
						created[event].secret = secret.secret as string;
					}
				} catch (error) {
					// Best-effort rollback; the original failure is the one worth reporting.
					await removeEndpoints.call(this, { endpoints: created }).catch(() => undefined);
					if (isRejectedAddress(error)) {
						const api = error as NodeApiError;
						api.message = 'Unimsg did not accept the webhook address of this workflow';
						const ref = api.context?.unimsgRequestId
							? ` Request ID: ${String(api.context.unimsgRequestId)} (give it to support).`
							: '';
						api.description = `Unimsg only registers public https:// addresses (not localhost or private networks). This workflow's webhook URL is ${webhookUrl}. For a local n8n, reach it through a tunnel or a domain and set the WEBHOOK_URL environment variable to that address, then activate the workflow again.${ref}`;
					}
					throw new NodeApiError(this.getNode(), error as JsonObject);
				}

				data.endpoints = created;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				await removeEndpoints.call(this, this.getWorkflowStaticData('node') as StaticData);
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const res = this.getResponseObject();

		const query = this.getQueryData() as IDataObject;
		const event = typeof query.event === 'string' ? query.event : '';
		const selected = this.getNodeParameter('events') as string[];
		const endpoint = (this.getWorkflowStaticData('node') as StaticData).endpoints?.[event];

		if (!endpoint || !selected.includes(event)) {
			res.status(404).send('Unknown event');
			return { noWebhookResponse: true };
		}

		const headers = this.getHeaderData();
		const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody;
		const valid =
			rawBody !== undefined &&
			verifySvixSignature(
				endpoint.secret,
				{
					id: headers['svix-id'] as string | undefined,
					timestamp: headers['svix-timestamp'] as string | undefined,
					signature: headers['svix-signature'] as string | undefined,
				},
				rawBody,
			);
		if (!valid) {
			res.status(401).send('Invalid signature');
			return { noWebhookResponse: true };
		}

		const body = this.getBodyData();
		const options = this.getNodeParameter('options', {}) as { channelAccountIds?: string[] };
		const allowed = options.channelAccountIds ?? [];
		const channelAccountId = body.channel_account_id;
		if (
			allowed.length > 0 &&
			typeof channelAccountId === 'string' &&
			!allowed.includes(channelAccountId)
		) {
			return { webhookResponse: 'Ignored' };
		}

		return {
			workflowData: [
				// Flat: {{ $json.content }} works straight away, no .data to dig through.
				this.helpers.returnJsonArray({ event, ...body }),
			],
		};
	}
}

/** Deletes the recorded endpoints. A 404 means it is already gone; other failures are kept and thrown. */
async function removeEndpoints(this: IHookFunctions, data: StaticData): Promise<void> {
	const endpoints = data.endpoints ?? {};
	const failed: Record<string, StoredEndpoint> = {};
	let firstError: unknown;

	for (const [event, endpoint] of Object.entries(endpoints)) {
		try {
			await unimsgApiRequest.call(
				this,
				'DELETE',
				`/webhooks/endpoints/${encodeURIComponent(endpoint.id)}`,
			);
		} catch (error) {
			if (isNotFound(error)) continue;
			failed[event] = endpoint;
			firstError ??= error;
		}
	}

	if (Object.keys(failed).length > 0) {
		data.endpoints = failed;
		throw new NodeApiError(this.getNode(), firstError as JsonObject);
	}
	delete data.endpoints;
}
