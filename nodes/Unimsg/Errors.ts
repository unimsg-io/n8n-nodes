/**
 * Turns a failed Unimsg request into something a person can act on: what went wrong, in plain
 * words, and what to do about it. Branches on the API's stable `error.code` (never on its
 * message) and on the HTTP status; the API's own message is the fallback.
 */

interface ErrorEnvelope {
	error?: {
		code?: string;
		message?: string;
		request_id?: string;
		details?: Array<{ field?: string; issue?: string }>;
		[key: string]: unknown;
	};
}

export interface FriendlyError {
	message: string;
	description?: string;
	httpCode?: string;
	/** The API's machine-readable code, when the answer carried one. */
	code?: string;
	requestId?: string;
}

interface RawFailure {
	code?: string;
	message?: string;
	response?: { status?: number; data?: unknown; body?: unknown; headers?: Record<string, unknown> };
	cause?: unknown;
	httpCode?: string | number;
}

/** What the failed call was, so the advice can name the endpoint's scope and the thing missing. */
export interface RequestInfo {
	method: string;
	endpoint: string;
	baseUrl: string;
}

/** The scopes an endpoint needs, as documented in the public API (`Requires …`). */
export function scopesFor(method: string, endpoint: string): string[] {
	const path = endpoint.split('?')[0];
	const write = method.toUpperCase() !== 'GET';
	if (path.startsWith('/webhooks')) return ['webhooks:manage'];
	if (path.startsWith('/messages')) return [write ? 'messages:send' : 'messages:read'];
	if (/^\/conversations\/[^/]+\/messages/.test(path))
		return ['conversations:read', 'messages:read'];
	if (path.startsWith('/conversations')) return ['conversations:read'];
	if (path.startsWith('/contacts')) return [write ? 'contacts:write' : 'contacts:read'];
	if (path.startsWith('/channel-accounts')) return ['channel_accounts:read'];
	if (path.startsWith('/members')) return ['members:read'];
	return [];
}

const THINGS: Array<[prefix: string, name: string]> = [
	['/messages', 'message'],
	['/contacts', 'contact'],
	['/conversations', 'conversation'],
	['/channel-accounts', 'channel account'],
	['/webhooks', 'webhook endpoint'],
	['/members', 'member'],
];

function thingAt(endpoint: string): string {
	const hit = THINGS.find(([prefix]) => endpoint.startsWith(prefix));
	return hit ? hit[1] : 'item';
}

/** The form's own names for the API's body fields, so "content" reads as "Text". */
const FIELD_LABELS: Record<string, string> = {
	channel_account_id: 'Channel Account',
	contact_id_or_identity: 'To',
	message_type: 'Message Type',
	content: 'Text',
	media_url: 'File URL',
	caption: 'Caption',
	metadata: 'Message content',
	reply_to_message_id: 'Reply To Message ID',
	email: 'Email',
	phone: 'Phone',
	first_name: 'First Name',
	last_name: 'Last Name',
	tags: 'Tags',
	url: 'Webhook URL',
	identifier_value: 'Address',
	channel_type: 'Channel',
};

function labelOf(field: string): string {
	const top = field.split(/[.[]/)[0];
	return FIELD_LABELS[field] ?? FIELD_LABELS[top] ?? field;
}

const RETRY_HINT = 'Try again; turn on Retry On Fail for this node if it repeats.';
const SELF_SIGNED =
	'The server’s TLS certificate is not trusted (self-signed). Use an address with a valid certificate.';

const NETWORK: Record<string, string> = {
	ENOTFOUND: 'The address could not be found. Check the Base URL in the Unimsg API credential.',
	EAI_AGAIN: 'The address could not be looked up (DNS). Check your network and the Base URL.',
	ECONNREFUSED:
		'Nothing answered at that address. Check the Base URL in the Unimsg API credential, and that the service is running.',
	ECONNRESET: `The connection was cut off. ${RETRY_HINT}`,
	ETIMEDOUT: `Unimsg did not answer in time. ${RETRY_HINT}`,
	ECONNABORTED: `Unimsg did not answer in time. ${RETRY_HINT}`,
	ERR_INVALID_URL:
		'The Base URL is not a valid address. It should look like https://app.unimsg.io/api/public/v1',
	DEPTH_ZERO_SELF_SIGNED_CERT: SELF_SIGNED,
	SELF_SIGNED_CERT_IN_CHAIN: SELF_SIGNED,
	UNABLE_TO_VERIFY_LEAF_SIGNATURE:
		'The server’s TLS certificate could not be verified. Check the Base URL and the server’s certificate.',
	CERT_HAS_EXPIRED: 'The server’s TLS certificate has expired.',
	ERR_TLS_CERT_ALTNAME_INVALID:
		'The server’s TLS certificate is for a different address. Check the Base URL.',
};

function envelopeOf(failure: RawFailure): ErrorEnvelope | undefined {
	const cause = failure.cause as RawFailure | undefined;
	const raw =
		failure.response?.data ??
		failure.response?.body ??
		cause?.response?.data ??
		cause?.response?.body;
	if (typeof raw === 'string') {
		try {
			return JSON.parse(raw) as ErrorEnvelope;
		} catch {
			return undefined;
		}
	}
	return typeof raw === 'object' && raw !== null ? (raw as ErrorEnvelope) : undefined;
}

function statusOf(failure: RawFailure): number | undefined {
	const cause = failure.cause as RawFailure | undefined;
	const raw = failure.response?.status ?? cause?.response?.status ?? failure.httpCode;
	const status = Number(raw);
	return Number.isInteger(status) && status >= 100 ? status : undefined;
}

function headerOf(failure: RawFailure, name: string): string | undefined {
	const cause = failure.cause as RawFailure | undefined;
	const headers = failure.response?.headers ?? cause?.response?.headers;
	const value = headers?.[name] ?? headers?.[name.toLowerCase()];
	return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function networkCode(failure: RawFailure): string | undefined {
	const cause = failure.cause as RawFailure | undefined;
	return [failure.code, cause?.code].find((code) => code !== undefined && code in NETWORK);
}

/** Joins sentences into one description, skipping the empty ones. */
function lines(...parts: Array<string | undefined>): string | undefined {
	const text = parts.filter((part): part is string => Boolean(part && part.trim())).join(' ');
	return text === '' ? undefined : text;
}

function detailLines(envelope: ErrorEnvelope | undefined): string | undefined {
	const details = envelope?.error?.details;
	if (!Array.isArray(details) || details.length === 0) return undefined;
	const shown = details
		.filter((d) => d.field || d.issue)
		.slice(0, 5)
		.map((d) => (d.field ? `${labelOf(d.field)}: ${d.issue ?? 'is not valid'}` : String(d.issue)));
	return shown.length > 0 ? `Check — ${shown.join('; ')}.` : undefined;
}

function billingNote(envelope: ErrorEnvelope | undefined): string | undefined {
	const e = envelope?.error;
	if (!e) return undefined;
	const bits: string[] = [];
	if (typeof e.plan === 'string') bits.push(`plan ${e.plan}`);
	if (typeof e.limit === 'string' && typeof e.max === 'number') {
		bits.push(`${e.limit} limit ${e.max}`);
	}
	return bits.length > 0 ? `(${bits.join(', ')})` : undefined;
}

/**
 * Works out the message and advice for a failed request. Never includes request headers or
 * the API key: only what the API answered and what we know about the call.
 */
export function explainFailure(error: unknown, request: RequestInfo): FriendlyError {
	const failure = (error ?? {}) as RawFailure;
	const status = statusOf(failure);
	const envelope = envelopeOf(failure);
	const api = envelope?.error;
	const code = typeof api?.code === 'string' ? api.code : undefined;
	const apiMessage = typeof api?.message === 'string' ? api.message : undefined;
	const requestId =
		typeof api?.request_id === 'string' && api.request_id ? api.request_id : undefined;
	const ref = requestId ? `Request ID: ${requestId} (give it to support).` : undefined;
	const make = (message: string, description?: string): FriendlyError => ({
		message,
		description: lines(description, ref),
		httpCode: status === undefined ? undefined : String(status),
		code,
		requestId,
	});

	// No answer at all: the address, the network or TLS is at fault, not the request.
	if (status === undefined) {
		const net = networkCode(failure);
		if (net) return make(`Could not reach Unimsg at ${request.baseUrl}`, NETWORK[net]);
		return make(
			`Could not complete the request to Unimsg${failure.message ? `: ${failure.message}` : ''}`,
			`Check the Base URL in the Unimsg API credential (${request.baseUrl}) and your network.`,
		);
	}

	const thing = thingAt(request.endpoint);
	const scopes = scopesFor(request.method, request.endpoint);
	const wait = headerOf(failure, 'Retry-After');
	const rateLimited = (): FriendlyError =>
		make(
			'Too many requests to Unimsg',
			wait
				? `Wait ${wait} seconds and run the step again. Retry On Fail with a wait time does it automatically.`
				: 'Wait a moment and run the step again. Retry On Fail with a wait time does it automatically.',
		);

	switch (code) {
		case 'insufficient_scope':
			return make(
				scopes.length > 0
					? `This API key is not allowed to do that: it needs the ${scopes.join(' and ')} scope${scopes.length > 1 ? 's' : ''}`
					: 'This API key is not allowed to do that: a scope is missing',
				'Edit the API key in Unimsg (Workspace Settings → API Keys) to add the scope, or create a new key and select it in the Unimsg API credential.',
			);
		case 'forbidden':
			return make(
				apiMessage ?? 'This API key may not use that channel account',
				'The key has a channel-account allowlist that does not include it. Add the account to the key in Unimsg, or choose another account.',
			);
		case 'unauthorized':
			return make(
				'Unimsg did not accept the API key',
				'Open the Unimsg API credential and check the key: it must be complete, not revoked, and from the right workspace. A key created a moment ago can take a short while to start working.',
			);
		case 'not_found':
			return make(
				`That ${thing} was not found`,
				`There is no such ${thing} in this workspace (or the API key cannot see it). Check the ID or the value you entered.`,
			);
		case 'validation_failed':
		case 'message_type_unavailable':
		case 'media_not_allowed':
		case 'media_source_not_allowed':
			return make(
				apiMessage ?? 'Unimsg did not accept the request',
				lines(
					detailLines(envelope),
					code === 'media_source_not_allowed'
						? 'Use a public https link that Unimsg is allowed to download.'
						: code === 'media_not_allowed'
							? 'Use a file of a type and size the channel accepts.'
							: undefined,
				),
			);
		case 'media_unreachable':
			return make(
				'Unimsg could not download the file',
				'Check that the File URL opens from the internet without a login. This can also be temporary: try again.',
			);
		case 'channel_disconnected':
			return make(
				'The channel account is disconnected',
				'Reconnect it in Unimsg (Channels), then run the step again.',
			);
		case 'channel_restricted':
		case 'channel_unavailable':
			return make(
				apiMessage ?? 'The channel account cannot send right now',
				'Check its status in Unimsg (Channels), and try again later.',
			);
		case 'recipient_unreachable':
			return make(
				'The recipient cannot be reached on this channel',
				'Check the phone number, email or handle in To, and that this channel account can message it.',
			);
		case 'cold_cap_reached':
			return make(
				'The daily limit for new contacts on this channel account is reached',
				'Set Options → If the Send Limit Is Reached to “Wait and Send Later”, or send again tomorrow.',
			);
		case 'idempotency_conflict':
			return make(
				apiMessage ?? 'This Idempotency Key was already used',
				'The same key was sent with different content, or the first request is still running. Change the key under Options, or leave it empty.',
			);
		case 'conflict':
			return make(
				'The record was changed by someone else',
				'Run the step again so it reads the latest version.',
			);
		case 'plan_limit_reached':
		case 'workspace_blocked':
		case 'broadcast_over_unfunded':
			return make(
				apiMessage ?? 'Your Unimsg plan does not allow this',
				lines(
					'Upgrade the plan or top up the balance in Unimsg, then run the step again.',
					billingNote(envelope),
				),
			);
		case 'rate_limited':
			return rateLimited();
		default:
	}

	// No known code: the answer did not come from the API's own error path, or the code is new.
	if (status === 401) {
		return make(
			'Unimsg did not accept the API key',
			`Open the Unimsg API credential and check the key. If the key is right, check the Base URL too: ${request.baseUrl} must be the public API of your Unimsg environment.`,
		);
	}
	if (status === 403) {
		return make(
			scopes.length > 0
				? `This API key is not allowed to do that (it may need ${scopes.join(' and ')})`
				: 'This API key is not allowed to do that',
			'Check the scopes and the channel allowlist of the API key in Unimsg.',
		);
	}
	if (status === 404 && !api) {
		return make(
			`Unimsg answered "not found" for ${request.method.toUpperCase()} ${request.endpoint}`,
			`If this is not a missing ${thing}, the Base URL is probably wrong: it should end with /api/public/v1 (now ${request.baseUrl}).`,
		);
	}
	if (status === 429) return rateLimited();
	if (status >= 500) {
		return make(
			status === 503
				? 'Unimsg is temporarily unavailable'
				: `Unimsg had a problem (HTTP ${status})`,
			'This is not caused by your workflow. Try again in a moment; turn on Retry On Fail for this node to do it automatically.',
		);
	}
	return make(
		apiMessage ?? `Unimsg answered with HTTP ${status}`,
		lines(detailLines(envelope), code ? `Error code: ${code}.` : undefined),
	);
}
