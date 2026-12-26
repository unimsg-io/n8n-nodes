import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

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
 * Errors are wrapped in a NodeApiError. The API's own `error.message` and
 * `error.code` are surfaced, never the request headers (which carry the key).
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
		throw new NodeApiError(this.getNode(), error as never, describeApiError(error));
	}
}

interface ApiErrorShape {
	error?: { code?: string; message?: string };
}

/** Pull the API's `{error:{code,message}}` envelope out of a failed request, when present. */
function describeApiError(error: unknown): { message?: string; description?: string } {
	const cause = error as {
		cause?: { response?: { body?: ApiErrorShape } };
		response?: { body?: ApiErrorShape };
	};
	const body = cause.response?.body ?? cause.cause?.response?.body;
	const apiError = body?.error;
	if (!apiError?.message) return {};
	return {
		message: apiError.message,
		description: apiError.code ? `Error code: ${apiError.code}` : undefined,
	};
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
