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
import {
	contactChannelFields,
	contactChannelOperations,
} from './descriptions/ContactChannelDescription';
import { contactFields, contactOperations } from './descriptions/ContactDescription';
import { conversationFields, conversationOperations } from './descriptions/ConversationDescription';
import { memberFields, memberOperations } from './descriptions/MemberDescription';
import { messageFields, messageOperations } from './descriptions/MessageDescription';
import {
	buildContactBody,
	channelName,
	contactKeyType,
	contactMatches,
	getList,
	mergeTags,
	resolveContactId,
	resolveIdentityId,
	splitList,
	unimsgApiRequest,
	unimsgApiRequestAllItems,
} from './GenericFunctions';
import { buildMessagePayload, type Fail } from './MessageBody';

/** Contacts are read with `search`; this caps how many hits an upsert compares. */
const UPSERT_SEARCH_LIMIT = 500;

export class Unimsg implements INodeType {
	// Programmatic style: looking a contact up by email or phone before acting, merging tags,
	// replying from a message ID and reading lists by offset or cursor all take several
	// dependent API calls per item, which declarative routing cannot express.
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
					{ name: 'Contact Channel', value: 'contactIdentity' },
					{ name: 'Conversation', value: 'conversation' },
					{ name: 'Member', value: 'member' },
					{ name: 'Message', value: 'message' },
				],
				default: 'message',
			},
			...messageOperations,
			...messageFields,
			...contactOperations,
			...contactFields,
			...contactChannelOperations,
			...contactChannelFields,
			...conversationOperations,
			...conversationFields,
			...memberOperations,
			...memberFields,
			...channelAccountOperations,
			...channelAccountFields,
		],
	};

	methods = {
		loadOptions: {
			async getChannelAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const accounts = await unimsgApiRequestAllItems.call(this, '/channel-accounts');
				return accounts.map((account) => ({
					name: `${account.name as string} (${channelName(account.channel_type)})`,
					value: account.id as string,
					description: (account.identifier as string) || undefined,
				}));
			},
			async getChannelTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const accounts = await unimsgApiRequestAllItems.call(this, '/channel-accounts');
				const types = [...new Set(accounts.map((account) => account.channel_type as string))];
				return types
					.map((type) => ({ name: channelName(type), value: type }))
					.sort((a, b) => a.name.localeCompare(b.name));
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
						responseData = await executeContactChannel.call(this, operation, i);
						break;
					case 'conversation':
						responseData = await executeConversation.call(this, operation, i);
						break;
					case 'member':
						responseData = await getList.call(this, i, '/members');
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
					returnData.push({ json: describeFailure(error), pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					// Already worded for the user (and returned as is by this constructor); only say which item.
					error.context ??= {};
					error.context.itemIndex ??= i;
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				// Our own form errors, and anything unexpected, as this node's error with its message.
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

type Result = IDataObject | IDataObject[];

/** What "Continue On Fail" puts on the item, so a later step can branch on it. */
function describeFailure(error: unknown): IDataObject {
	const e = error as NodeApiError & { context?: IDataObject };
	const out: IDataObject = { error: e.message };
	if (e.description) out.description = e.description;
	if (e.httpCode) out.status = Number(e.httpCode);
	if (e.context?.unimsgCode) out.code = e.context.unimsgCode;
	if (e.context?.unimsgRequestId) out.request_id = e.context.unimsgRequestId;
	return out;
}

function unknownOperation(ctx: IExecuteFunctions, operation: string, i: number): never {
	throw new NodeOperationError(ctx.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
}

function pathId(value: string): string {
	return encodeURIComponent(value.trim());
}

/** A form mistake the person can fix: reported as the node's own error, never as an API failure. */
function failer(ctx: IExecuteFunctions, i: number): Fail {
	return (message) => {
		throw new NodeOperationError(ctx.getNode(), message, { itemIndex: i });
	};
}

/** Stable across retries of the same step, so "Retry On Fail" cannot send a message twice. */
function defaultIdempotencyKey(ctx: IExecuteFunctions, i: number): string {
	return `n8n:${ctx.getExecutionId()}:${ctx.getNode().id}:${i}`;
}

// ---------------------------------------------------------------- message

async function executeMessage(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<Result> {
	switch (operation) {
		case 'send': {
			const kind = this.getNodeParameter('messageType', i) as string;
			const options = this.getNodeParameter('options', i, {}) as IDataObject;
			const form: IDataObject = {};
			for (const name of [
				'content',
				'mediaUrl',
				'caption',
				'latitude',
				'longitude',
				'locationName',
				'address',
				'question',
				'pollOptions',
				'allowMultiple',
				'bodyText',
				'buttons',
				'buttonText',
				'url',
				'listItems',
				'otherType',
				'metadata',
			]) {
				// n8n omits fields hidden for this type; null (not undefined) keeps it from throwing.
				form[name] = this.getNodeParameter(name, i, null) as IDataObject[string];
			}

			const body: IDataObject = {
				channel_account_id: this.getNodeParameter('channelAccountId', i) as string,
				contact_id_or_identity: (this.getNodeParameter('recipient', i) as string).trim(),
				...buildMessagePayload(kind, form, failer(this, i)),
			};
			if (options.replyToMessageId) body.reply_to_message_id = options.replyToMessageId;
			const delivery: IDataObject = {};
			if (options.deadlineSeconds) delivery.deadline_seconds = options.deadlineSeconds;
			if (options.onLimit) delivery.on_limit = options.onLimit;
			if (Object.keys(delivery).length > 0) body.delivery = delivery;

			const key = (options.idempotencyKey as string | undefined)?.trim();
			return await unimsgApiRequest.call(
				this,
				'POST',
				'/messages',
				body,
				{},
				{
					'Idempotency-Key': key || defaultIdempotencyKey(this, i),
				},
			);
		}
		case 'reply': {
			const messageId = (this.getNodeParameter('messageId', i) as string).trim();
			const original = await unimsgApiRequest.call(this, 'GET', `/messages/${pathId(messageId)}`);
			if (!original.contact_id) {
				throw new NodeOperationError(this.getNode(), 'This message has no contact to reply to', {
					itemIndex: i,
					description: 'Messages in group chats cannot be answered with Reply. Use Send instead.',
				});
			}
			const content = (this.getNodeParameter('content', i) as string).trim();
			if (content === '') {
				throw new NodeOperationError(this.getNode(), 'Text is required', { itemIndex: i });
			}
			return await unimsgApiRequest.call(
				this,
				'POST',
				'/messages',
				{
					channel_account_id: original.channel_account_id,
					contact_id_or_identity: original.contact_id,
					message_type: 'text',
					content,
					reply_to_message_id: original.id,
				},
				{},
				{ 'Idempotency-Key': defaultIdempotencyKey(this, i) },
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
			if (filters.contactId) {
				qs.contact_id = await resolveContactId.call(this, filters.contactId as string, i);
			}
			if (filters.direction) qs.direction = filters.direction;
			return await getList.call(this, i, '/messages', qs);
		}
		default:
			return unknownOperation(this, operation, i);
	}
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
				firstName: this.getNodeParameter('firstName', i, '') as string,
				lastName: this.getNodeParameter('lastName', i, '') as string,
				email: this.getNodeParameter('email', i, '') as string,
				phone: this.getNodeParameter('phone', i, '') as string,
			};
			return await unimsgApiRequest.call(this, 'POST', '/contacts', buildContactBody(fields));
		}
		case 'upsert': {
			const value = (this.getNodeParameter('emailOrPhone', i) as string).trim();
			const matchBy = contactKeyType(value);
			if (matchBy === undefined) {
				throw new NodeOperationError(this.getNode(), 'Enter an email address or a phone number', {
					itemIndex: i,
					description: `"${value}" is neither`,
				});
			}
			const fields = {
				...(this.getNodeParameter('additionalFields', i, {}) as IDataObject),
				firstName: this.getNodeParameter('firstName', i, '') as string,
				lastName: this.getNodeParameter('lastName', i, '') as string,
			};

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
			const id = await resolveContactId.call(
				this,
				this.getNodeParameter('contactId', i) as string,
				i,
			);
			return await unimsgApiRequest.call(this, 'GET', `/contacts/${pathId(id)}`);
		}
		case 'getAll': {
			const search = (this.getNodeParameter('search', i, '') as string).trim();
			return await getList.call(this, i, '/contacts', search ? { search } : {}, 'offset');
		}
		case 'update': {
			const id = await resolveContactId.call(
				this,
				this.getNodeParameter('contactId', i) as string,
				i,
			);
			const body = buildContactBody(this.getNodeParameter('updateFields', i, {}) as IDataObject);
			if (Object.keys(body).length === 0) {
				throw new NodeOperationError(this.getNode(), 'Add at least one field to update', {
					itemIndex: i,
					description: 'Use "Add Field" under Update Fields.',
				});
			}
			return await unimsgApiRequest.call(this, 'PATCH', `/contacts/${pathId(id)}`, body);
		}
		case 'delete': {
			const id = await resolveContactId.call(
				this,
				this.getNodeParameter('contactId', i) as string,
				i,
			);
			await unimsgApiRequest.call(this, 'DELETE', `/contacts/${pathId(id)}`);
			return { deleted: true, id };
		}
		case 'addTags':
		case 'removeTags': {
			const id = await resolveContactId.call(
				this,
				this.getNodeParameter('contactId', i) as string,
				i,
			);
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

// ---------------------------------------------------------------- contact channel

async function executeContactChannel(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<Result> {
	const contactId = await resolveContactId.call(
		this,
		this.getNodeParameter('contactId', i) as string,
		i,
	);
	const base = `/contacts/${pathId(contactId)}/identities`;
	switch (operation) {
		case 'getAll':
			// A contact has a handful of addresses, so this list has no Return All / Limit pair.
			return await unimsgApiRequestAllItems.call(this, base);
		case 'add':
			return await unimsgApiRequest.call(this, 'POST', base, {
				channel_type: this.getNodeParameter('channelType', i) as string,
				identifier_value: (this.getNodeParameter('identifierValue', i) as string).trim(),
			});
		case 'optOut':
		case 'optIn': {
			const identityId = await resolveIdentityId.call(
				this,
				contactId,
				this.getNodeParameter('identity', i) as string,
				i,
			);
			const action = operation === 'optOut' ? 'opt-out' : 'opt-in';
			return await unimsgApiRequest.call(this, 'POST', `${base}/${pathId(identityId)}/${action}`);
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
			if (filters.contactId) {
				qs.contact_id = await resolveContactId.call(this, filters.contactId as string, i);
			}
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
