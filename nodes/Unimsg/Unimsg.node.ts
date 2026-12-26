import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	channelAccountFields,
	channelAccountOperations,
} from './descriptions/ChannelAccountDescription';
import { contactFields, contactOperations } from './descriptions/ContactDescription';
import {
	contactIdentityFields,
	contactIdentityOperations,
} from './descriptions/ContactIdentityDescription';
import { conversationFields, conversationOperations } from './descriptions/ConversationDescription';
import { messageFields, messageOperations } from './descriptions/MessageDescription';
import {
	buildContactBody,
	contactMatches,
	getList,
	mergeTags,
	splitList,
	unimsgApiRequest,
	unimsgApiRequestAllItems,
} from './GenericFunctions';

/** Contacts are read with `search`; this caps how many hits an upsert compares. */
const UPSERT_SEARCH_LIMIT = 500;

export class Unimsg implements INodeType {
	// Programmatic style: Create or Update, Add/Remove Tags and "return all" need several
	// dependent API calls per item (search then write, read then merge then write, paging
	// by offset for contacts and by cursor elsewhere), which declarative routing cannot express.
	description: INodeTypeDescription = {
		displayName: 'Unimsg',
		name: 'unimsg',
		icon: { light: 'file:unimsg.svg', dark: 'file:unimsg.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send messages and manage contacts, conversations and channels in Unimsg',
		defaults: { name: 'Unimsg' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'unimsgApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Channel Account', value: 'channelAccount' },
					{ name: 'Contact', value: 'contact' },
					{ name: 'Contact Identity', value: 'contactIdentity' },
					{ name: 'Conversation', value: 'conversation' },
					{ name: 'Message', value: 'message' },
				],
				default: 'message',
			},
			...messageOperations,
			...messageFields,
			...contactOperations,
			...contactFields,
			...contactIdentityOperations,
			...contactIdentityFields,
			...conversationOperations,
			...conversationFields,
			...channelAccountOperations,
			...channelAccountFields,
		],
	};

	methods = {
		loadOptions: {
			async getChannelAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const accounts = await unimsgApiRequestAllItems.call(this, '/channel-accounts');
				return accounts.map((account) => ({
					name: `${account.name as string} (${account.channel_type as string})`,
					value: account.id as string,
					description: (account.identifier as string) || undefined,
				}));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				let responseData: IDataObject | IDataObject[];
				switch (resource) {
					case 'message':
						responseData = await executeMessage.call(this, operation, i);
						break;
					case 'contact':
						responseData = await executeContact.call(this, operation, i);
						break;
					case 'contactIdentity':
						responseData = await executeContactIdentity.call(this, operation, i);
						break;
					case 'conversation':
						responseData = await executeConversation.call(this, operation, i);
						break;
					case 'channelAccount':
						responseData = await executeChannelAccount.call(this, operation, i);
						break;
					default:
						throw new NodeOperationError(this.getNode(), `Unknown resource: ${resource}`, {
							itemIndex: i,
						});
				}

				returnData.push(
					...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(responseData), {
						itemData: { item: i },
					}),
				);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeOperationError) {
					error.context.itemIndex ??= i;
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				// An error that is already a NodeApiError is returned as is by this constructor.
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

type Result = IDataObject | IDataObject[];

function unknownOperation(ctx: IExecuteFunctions, operation: string, i: number): never {
	throw new NodeOperationError(ctx.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
}

function pathId(value: string): string {
	return encodeURIComponent(value.trim());
}

// ---------------------------------------------------------------- message

async function executeMessage(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<Result> {
	switch (operation) {
		case 'send': {
			const messageType = this.getNodeParameter('messageType', i) as string;
			const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;

			const body: IDataObject = {
				channel_account_id: this.getNodeParameter('channelAccountId', i) as string,
				contact_id_or_identity: (this.getNodeParameter('recipient', i) as string).trim(),
				message_type: messageType,
			};
			if (messageType === 'text') {
				body.content = this.getNodeParameter('content', i) as string;
			}
			if (
				['image', 'video', 'audio', 'voice', 'document', 'sticker', 'gif'].includes(messageType)
			) {
				body.media_url = (this.getNodeParameter('mediaUrl', i) as string).trim();
			}
			if (
				[
					'location',
					'contact',
					'event',
					'poll',
					'buttons',
					'list',
					'cta_url',
					'cta_copy',
					'cta_call',
					'request_phone',
					'carousel',
				].includes(messageType)
			) {
				body.metadata = parseMetadata(this, this.getNodeParameter('metadata', i), i);
			}
			if (extra.caption) body.caption = extra.caption;
			if (extra.replyToMessageId) body.reply_to_message_id = extra.replyToMessageId;

			const delivery: IDataObject = {};
			if (extra.deadlineSeconds) delivery.deadline_seconds = extra.deadlineSeconds;
			if (extra.onLimit) delivery.on_limit = extra.onLimit;
			if (Object.keys(delivery).length > 0) body.delivery = delivery;

			// The API requires an Idempotency-Key on every send. The default is stable across
			// retries of the same step, so "Retry On Fail" cannot send a message twice.
			const idempotencyKey =
				(extra.idempotencyKey as string | undefined)?.trim() ||
				`n8n:${this.getExecutionId()}:${this.getNode().id}:${i}`;

			return await unimsgApiRequest.call(
				this,
				'POST',
				'/messages',
				body,
				{},
				{
					'Idempotency-Key': idempotencyKey,
				},
			);
		}
		case 'get': {
			const id = this.getNodeParameter('messageId', i) as string;
			return await unimsgApiRequest.call(this, 'GET', `/messages/${pathId(id)}`);
		}
		case 'getAll': {
			const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
			const qs: IDataObject = {};
			if (filters.channelAccountId) qs.channel_account_id = filters.channelAccountId;
			if (filters.contactId) qs.contact_id = filters.contactId;
			if (filters.direction) qs.direction = filters.direction;
			return await getList.call(this, i, '/messages', qs);
		}
		default:
			return unknownOperation(this, operation, i);
	}
}

function parseMetadata(ctx: IExecuteFunctions, raw: unknown, i: number): IDataObject {
	let value = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch {
			throw new NodeOperationError(ctx.getNode(), 'Metadata is not valid JSON', { itemIndex: i });
		}
	}
	if (
		typeof value !== 'object' ||
		value === null ||
		Array.isArray(value) ||
		Object.keys(value).length === 0
	) {
		throw new NodeOperationError(ctx.getNode(), 'Metadata must be a non-empty JSON object', {
			itemIndex: i,
		});
	}
	return value as IDataObject;
}

// ---------------------------------------------------------------- contact

async function executeContact(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<Result> {
	switch (operation) {
		case 'create': {
			const fields = {
				...(this.getNodeParameter('additionalFields', i, {}) as IDataObject),
				email: this.getNodeParameter('email', i, '') as string,
				phone: this.getNodeParameter('phone', i, '') as string,
				identities: this.getNodeParameter('identities', i, {}) as IDataObject,
			};
			return await unimsgApiRequest.call(this, 'POST', '/contacts', buildContactBody(fields));
		}
		case 'upsert': {
			const matchBy = this.getNodeParameter('matchBy', i) as 'email' | 'phone';
			const value = (this.getNodeParameter(matchBy, i) as string).trim();
			const fields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;

			const hits = await unimsgApiRequestAllItems.call(
				this,
				'/contacts',
				{ search: value },
				UPSERT_SEARCH_LIMIT,
				'offset',
			);
			const existing = hits.find((contact) => contactMatches(contact, matchBy, value));
			if (existing) {
				return await unimsgApiRequest.call(
					this,
					'PATCH',
					`/contacts/${pathId(existing.id as string)}`,
					buildContactBody(fields),
				);
			}
			return await unimsgApiRequest.call(
				this,
				'POST',
				'/contacts',
				buildContactBody({ ...fields, [matchBy]: value }),
			);
		}
		case 'get': {
			const id = this.getNodeParameter('contactId', i) as string;
			return await unimsgApiRequest.call(this, 'GET', `/contacts/${pathId(id)}`);
		}
		case 'getAll': {
			const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
			const qs: IDataObject = {};
			if (filters.search) qs.search = filters.search;
			return await getList.call(this, i, '/contacts', qs, 'offset');
		}
		case 'update': {
			const id = this.getNodeParameter('contactId', i) as string;
			const body = buildContactBody(this.getNodeParameter('updateFields', i, {}) as IDataObject);
			if (Object.keys(body).length === 0) {
				throw new NodeOperationError(this.getNode(), 'Add at least one field to update', {
					itemIndex: i,
				});
			}
			return await unimsgApiRequest.call(this, 'PATCH', `/contacts/${pathId(id)}`, body);
		}
		case 'delete': {
			const id = this.getNodeParameter('contactId', i) as string;
			await unimsgApiRequest.call(this, 'DELETE', `/contacts/${pathId(id)}`);
			return { deleted: true, id };
		}
		case 'addTags':
		case 'removeTags': {
			const id = this.getNodeParameter('contactId', i) as string;
			const tags = splitList(this.getNodeParameter('tagList', i) as string);
			if (tags.length === 0) {
				throw new NodeOperationError(this.getNode(), 'Enter at least one tag', { itemIndex: i });
			}
			// The API replaces the whole tag array, so read it first and write back the merge.
			const contact = await unimsgApiRequest.call(this, 'GET', `/contacts/${pathId(id)}`);
			const current = (contact.tags as string[] | undefined) ?? [];
			const next =
				operation === 'addTags' ? mergeTags(current, tags, []) : mergeTags(current, [], tags);
			return await unimsgApiRequest.call(this, 'PATCH', `/contacts/${pathId(id)}`, { tags: next });
		}
		default:
			return unknownOperation(this, operation, i);
	}
}

// ---------------------------------------------------------------- contact identity

async function executeContactIdentity(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<Result> {
	const contactId = pathId(this.getNodeParameter('contactId', i) as string);
	switch (operation) {
		case 'getAll':
			// A contact has a handful of addresses, so this list has no Return All / Limit pair.
			return await unimsgApiRequestAllItems.call(this, `/contacts/${contactId}/identities`);
		case 'add': {
			const body: IDataObject = {
				channel_type: this.getNodeParameter('channelType', i) as string,
				identifier_value: (this.getNodeParameter('identifierValue', i) as string).trim(),
			};
			const identifierType = this.getNodeParameter('identifierType', i, '') as string;
			if (identifierType) body.identifier_type = identifierType;
			return await unimsgApiRequest.call(this, 'POST', `/contacts/${contactId}/identities`, body);
		}
		case 'optOut':
		case 'optIn': {
			const identityId = pathId(this.getNodeParameter('identityId', i) as string);
			const action = operation === 'optOut' ? 'opt-out' : 'opt-in';
			return await unimsgApiRequest.call(
				this,
				'POST',
				`/contacts/${contactId}/identities/${identityId}/${action}`,
			);
		}
		default:
			return unknownOperation(this, operation, i);
	}
}

// ---------------------------------------------------------------- conversation

async function executeConversation(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<Result> {
	switch (operation) {
		case 'get': {
			const id = this.getNodeParameter('conversationId', i) as string;
			return await unimsgApiRequest.call(this, 'GET', `/conversations/${pathId(id)}`);
		}
		case 'getAll': {
			const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
			const qs: IDataObject = {};
			if (filters.channelAccountId) qs.channel_account_id = filters.channelAccountId;
			if (filters.contactId) qs.contact_id = filters.contactId;
			if (filters.status) qs.status = filters.status;
			return await getList.call(this, i, '/conversations', qs);
		}
		case 'getMessages': {
			const id = this.getNodeParameter('conversationId', i) as string;
			return await getList.call(this, i, `/conversations/${pathId(id)}/messages`);
		}
		default:
			return unknownOperation(this, operation, i);
	}
}

// ---------------------------------------------------------------- channel account

async function executeChannelAccount(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<Result> {
	switch (operation) {
		case 'get': {
			const id = this.getNodeParameter('accountId', i) as string;
			return await unimsgApiRequest.call(this, 'GET', `/channel-accounts/${pathId(id)}`);
		}
		case 'getAll':
			return await getList.call(this, i, '/channel-accounts');
		case 'getSendBudget': {
			const id = this.getNodeParameter('accountId', i) as string;
			return await unimsgApiRequest.call(
				this,
				'GET',
				`/channel-accounts/${pathId(id)}/send-budget`,
			);
		}
		default:
			return unknownOperation(this, operation, i);
	}
}
