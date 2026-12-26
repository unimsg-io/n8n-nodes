import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import { explainFailure } from './Errors';

export type UnimsgContext =
	| IExecuteFunctions
	| ILoadOptionsFunctions
	| IHookFunctions
	| IWebhookFunctions;

/** Largest page the public API serves (`maxPageLimit` in core). */
export const MAX_PAGE_SIZE = 100;

export function trimBaseUrl(baseUrl: string): string {
	return baseUrl.replace(/\/+$/, '');
}

/**
 * Calls the Unimsg public API with the `unimsgApi` credential.
 *
 * Errors are wrapped in a NodeApiError whose message says what went wrong and whose
 * description says what to do (see Errors.ts). The request headers, which carry the key,
 * are never part of it.
 */
export async function unimsgApiRequest(
	this: UnimsgContext,
	method: IHttpRequestMethods,
	endpoint: string,
	body: IDataObject = {},
	qs: IDataObject = {},
	headers: IDataObject = {},
): Promise<IDataObject> {
	const credentials = await this.getCredentials('unimsgApi');
	if (typeof credentials.baseUrl !== 'string' || credentials.baseUrl.trim() === '') {
		throw new NodeOperationError(this.getNode(), 'The Unimsg API credential has no Base URL', {
			description:
				'Open the credential and set it, for example https://app.unimsg.io/api/public/v1',
		});
	}

	const options: IHttpRequestOptions = {
		method,
		url: `${trimBaseUrl(credentials.baseUrl as string)}${endpoint}`,
		qs,
		headers,
		json: true,
	};
	if (Object.keys(body).length > 0) {
		options.body = body;
	}

	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'unimsgApi',
			options,
		)) as IDataObject;
	} catch (error) {
		const friendly = explainFailure(error, {
			method,
			endpoint,
			baseUrl: trimBaseUrl(credentials.baseUrl as string),
		});
		const wrapped = new NodeApiError(this.getNode(), error as never, {
			message: friendly.message,
			httpCode: friendly.httpCode,
		});
		// Set after construction: n8n would otherwise swap in the API's message as the description,
		// and its own wording for network error codes as the message.
		wrapped.message = friendly.message;
		wrapped.description = friendly.description;
		// Kept for the node's "continue on fail" output and for callers that branch on it.
		if (friendly.code) wrapped.context.unimsgCode = friendly.code;
		if (friendly.requestId) wrapped.context.unimsgRequestId = friendly.requestId;
		throw wrapped;
	}
}

interface ListResponse {
	items?: IDataObject[];
	next_cursor?: string | null;
}

/**
 * Reads a list endpoint to the end (or until `limit` items).
 *
 * Most lists page by opaque `cursor`/`next_cursor`. `GET /contacts` is the exception:
 * it pages by `offset` and always answers `next_cursor: null`, so `mode: 'offset'`
 * keeps reading until a short page comes back.
 */
export async function unimsgApiRequestAllItems(
	this: UnimsgContext,
	endpoint: string,
	qs: IDataObject = {},
	limit?: number,
	mode: 'cursor' | 'offset' = 'cursor',
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	let cursor: string | undefined;
	let offset = 0;

	for (;;) {
		const remaining = limit === undefined ? MAX_PAGE_SIZE : limit - results.length;
		const pageSize = Math.min(MAX_PAGE_SIZE, remaining);
		const pageQs: IDataObject = { ...qs, limit: pageSize };
		if (mode === 'cursor' && cursor) pageQs.cursor = cursor;
		if (mode === 'offset') pageQs.offset = offset;

		const page = (await unimsgApiRequest.call(this, 'GET', endpoint, {}, pageQs)) as ListResponse;
		const items = page.items ?? [];
		results.push(...items);

		if (limit !== undefined && results.length >= limit) return results.slice(0, limit);
		if (mode === 'offset') {
			if (items.length < pageSize) return results;
			offset += items.length;
		} else {
			if (!page.next_cursor || items.length === 0) return results;
			cursor = page.next_cursor;
		}
	}
}

/** Reads a list and applies the standard Return All / Limit pair of parameters. */
export async function getList(
	this: IExecuteFunctions,
	itemIndex: number,
	endpoint: string,
	qs: IDataObject = {},
	mode: 'cursor' | 'offset' = 'cursor',
): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', itemIndex) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', itemIndex) as number);
	return await unimsgApiRequestAllItems.call(this, endpoint, qs, limit, mode);
}

/** Splits a comma separated list into trimmed, non-empty, de-duplicated values. */
export function splitList(value: string): string[] {
	return [
		...new Set(
			value
				.split(',')
				.map((part) => part.trim())
				.filter(Boolean),
		),
	];
}

/** Adds and removes tags on an existing tag array, preserving order and removing duplicates. */
export function mergeTags(current: string[], add: string[], remove: string[]): string[] {
	const removed = new Set(remove);
	return [...new Set([...current, ...add])].filter((tag) => !removed.has(tag));
}

const CONTACT_STRING_FIELDS: Array<[param: string, apiField: string]> = [
	['firstName', 'first_name'],
	['lastName', 'last_name'],
	['displayName', 'display_name'],
	['avatarUrl', 'avatar_url'],
	['email', 'email'],
	['phone', 'phone'],
	['companyName', 'company_name'],
	['jobTitle', 'job_title'],
	['status', 'status'],
];

/**
 * Maps the node's contact parameters to the API body. Empty values are left out, so
 * an update never blanks a field the user did not fill in.
 */
export function buildContactBody(fields: IDataObject): IDataObject {
	const body: IDataObject = {};
	for (const [param, apiField] of CONTACT_STRING_FIELDS) {
		const value = fields[param];
		if (typeof value === 'string' && value.trim() !== '') body[apiField] = value.trim();
	}
	if (typeof fields.tags === 'string' && fields.tags.trim() !== '') {
		body.tags = splitList(fields.tags);
	}
	const custom = (
		fields.customFields as { field?: Array<{ name: string; value: string }> } | undefined
	)?.field;
	if (custom && custom.length > 0) {
		body.custom_fields = Object.fromEntries(
			custom.filter((f) => f.name.trim() !== '').map((f) => [f.name.trim(), f.value]),
		);
	}
	const identities = (
		fields.identities as
			| { identity?: Array<{ channelType: string; identifierValue: string }> }
			| undefined
	)?.identity;
	if (identities && identities.length > 0) {
		body.identities = identities
			.filter((i) => i.channelType && i.identifierValue)
			.map((i) => ({ channel_type: i.channelType, identifier_value: i.identifierValue }));
	}
	return body;
}

/** True when a contact is the one `matchBy`/`value` points at, on its own field or any channel identity. */
export function contactMatches(
	contact: IDataObject,
	matchBy: 'email' | 'phone',
	value: string,
): boolean {
	const same = matchBy === 'email' ? sameEmail : samePhone;
	if (same(contact[matchBy], value)) return true;
	const identities = (contact.identities as IDataObject[] | undefined) ?? [];
	return identities.some(
		(identity) => identity.identifier_type === matchBy && same(identity.identifier_value, value),
	);
}

/** Compares phone numbers by digits only, so "+98 912…" matches "98912…". */
export function samePhone(a: unknown, b: unknown): boolean {
	const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');
	return digits(a) !== '' && digits(a) === digits(b);
}

export function sameEmail(a: unknown, b: unknown): boolean {
	const norm = (v: unknown) =>
		String(v ?? '')
			.trim()
			.toLowerCase();
	return norm(a) !== '' && norm(a) === norm(b);
}

/** Tells an email from a phone number; anything else (a name, say) cannot be matched exactly. */
export function contactKeyType(value: string): 'email' | 'phone' | undefined {
	const input = value.trim();
	if (input.includes('@')) return 'email';
	return input.replace(/\D/g, '').length >= 5 ? 'phone' : undefined;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
	return UUID_PATTERN.test(value.trim());
}

/** Largest number of search hits compared when looking a contact up by email or phone. */
const LOOKUP_LIMIT = 500;

/**
 * Lets every "Contact" field take an ID, an email address or a phone number.
 * An ID is used as is; an email or phone is searched and must match exactly, so a partial
 * search hit is never mistaken for the contact.
 */
export async function resolveContactId(
	this: IExecuteFunctions,
	value: string,
	itemIndex: number,
): Promise<string> {
	const input = value.trim();
	if (isUuid(input)) return input;

	const matchBy = contactKeyType(input);
	if (matchBy === undefined) {
		throw new NodeOperationError(
			this.getNode(),
			'Enter a contact ID, an email address or a phone number',
			{ itemIndex, description: `"${input}" is none of these` },
		);
	}

	const hits = await unimsgApiRequestAllItems.call(
		this,
		'/contacts',
		{ search: input },
		LOOKUP_LIMIT,
		'offset',
	);
	const found = hits.find((contact) => contactMatches(contact, matchBy, input));
	if (!found) {
		throw new NodeOperationError(this.getNode(), `No contact found for "${input}"`, {
			itemIndex,
			description: 'Check the email or phone number, or use the contact ID.',
		});
	}
	return found.id as string;
}

/** An identity is given as its ID, or as the address itself (phone, email or handle). */
export async function resolveIdentityId(
	this: IExecuteFunctions,
	contactId: string,
	value: string,
	itemIndex: number,
): Promise<string> {
	const input = value.trim();
	if (isUuid(input)) return input;

	const identities = await unimsgApiRequestAllItems.call(
		this,
		`/contacts/${encodeURIComponent(contactId)}/identities`,
	);
	const wanted = input.replace(/^@/, '').toLowerCase();
	const found = identities.find((identity) => {
		const address = String(identity.identifier_value ?? '');
		return (
			address.replace(/^@/, '').toLowerCase() === wanted ||
			samePhone(address, input) ||
			sameEmail(address, input)
		);
	});
	if (!found) {
		throw new NodeOperationError(this.getNode(), `This contact has no channel address "${input}"`, {
			itemIndex,
			description: 'Use Contact Channel → Get Many to see the addresses of a contact.',
		});
	}
	return found.id as string;
}

/** What people call each channel, so a list shows "WhatsApp" and not the adapter's slug. */
const CHANNEL_NAMES: Record<string, string> = {
	baileys: 'WhatsApp',
	telego: 'Telegram',
	livechat: 'Live Chat',
	instago: 'Instagram',
	balgo: 'Bale',
	rubigo: 'Rubika',
	eitago: 'Eitaa',
};

export function channelName(type: unknown): string {
	const slug = String(type);
	return CHANNEL_NAMES[slug] ?? slug;
}
