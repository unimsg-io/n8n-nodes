import { describe, expect, it } from 'vitest';

import { explainFailure, scopesFor } from '../nodes/Unimsg/Errors';

const request = {
	method: 'POST',
	endpoint: '/messages',
	baseUrl: 'https://unimsg.test/api/public/v1',
};

function apiError(
	status: number,
	code: string | undefined,
	message = 'm',
	extra: object = {},
	headers: Record<string, string> = {},
) {
	return Object.assign(new Error(`Request failed with status code ${status}`), {
		response: {
			status,
			data: code ? { error: { code, message, request_id: 'req-7', ...extra } } : '<html>bad</html>',
			headers,
		},
	});
}

describe('scopesFor', () => {
	it.each([
		['POST', '/messages', ['messages:send']],
		['GET', '/messages/m1', ['messages:read']],
		['GET', '/contacts?limit=1', ['contacts:read']],
		['PATCH', '/contacts/c1', ['contacts:write']],
		['POST', '/contacts/c1/identities/i1/opt-out', ['contacts:write']],
		['GET', '/contacts/c1/identities', ['contacts:read']],
		['GET', '/conversations', ['conversations:read']],
		['GET', '/conversations/x/messages', ['conversations:read', 'messages:read']],
		['GET', '/members', ['members:read']],
		['GET', '/channel-accounts/a/send-budget', ['channel_accounts:read']],
		['POST', '/webhooks/endpoints', ['webhooks:manage']],
		['GET', '/something-new', []],
	])('%s %s', (method, endpoint, scopes) => {
		expect(scopesFor(method, endpoint)).toEqual(scopes);
	});
});

describe('explainFailure by API code', () => {
	it.each([
		['insufficient_scope', 403, /needs the messages:send scope/, /API Keys/],
		['forbidden', 403, /not allowed to use the given channel account|may not use/, /allowlist/],
		['unauthorized', 401, /did not accept the API key/, /not revoked/],
		['not_found', 404, /That message was not found/, /Check the ID/],
		['channel_disconnected', 409, /disconnected/, /Reconnect/],
		['recipient_unreachable', 409, /cannot be reached/, /phone number, email or handle/],
		['cold_cap_reached', 429, /daily limit for new contacts/, /Wait and Send Later/],
		['idempotency_conflict', 409, /Idempotency|already/, /Options/],
		['conflict', 409, /changed by someone else/, /again/],
		['media_unreachable', 502, /could not download the file/, /File URL/],
		['media_source_not_allowed', 422, /./, /public https link/],
		['plan_limit_reached', 402, /./, /Upgrade the plan/],
	])('%s', (code, status, message, advice) => {
		const result = explainFailure(
			apiError(
				status,
				code,
				code === 'forbidden'
					? 'This API key is not allowed to use the given channel account.'
					: code === 'idempotency_conflict'
						? 'Idempotency-Key reused with a different request body.'
						: 'm',
			),
			request,
		);
		expect(result.message).toMatch(message);
		expect(result.description).toMatch(advice);
		expect(result.description).toContain('Request ID: req-7');
		expect(result.code).toBe(code);
		expect(result.httpCode).toBe(String(status));
	});

	it('lists the failing fields by the names on the form', () => {
		const result = explainFailure(
			apiError(422, 'validation_failed', 'Request body failed validation.', {
				details: [
					{ field: 'media_url', issue: 'must be a URL' },
					{ field: 'contact_id_or_identity', issue: 'is required' },
					{ field: 'metadata.options', issue: 'needs 2 items' },
				],
			}),
			request,
		);
		expect(result.message).toBe('Request body failed validation.');
		expect(result.description).toContain('File URL: must be a URL');
		expect(result.description).toContain('To: is required');
		expect(result.description).toContain('Message content: needs 2 items');
	});

	it('shows the plan numbers on a billing refusal', () => {
		const result = explainFailure(
			apiError(402, 'plan_limit_reached', 'Plan limit reached.', {
				plan: 'free',
				limit: 'contacts',
				max: 100,
			}),
			request,
		);
		expect(result.description).toContain('plan free, contacts limit 100');
	});

	it('tells the wait from Retry-After on 429', () => {
		const result = explainFailure(
			apiError(429, 'rate_limited', 'Too many requests.', {}, { 'retry-after': '12' }),
			request,
		);
		expect(result.message).toBe('Too many requests to Unimsg');
		expect(result.description).toContain('Wait 12 seconds');
	});

	it('falls back to the API message for a code it does not know', () => {
		const result = explainFailure(
			apiError(409, 'brand_new_code', 'Something new happened.'),
			request,
		);
		expect(result.message).toBe('Something new happened.');
		expect(result.description).toContain('Error code: brand_new_code.');
	});
});

describe('explainFailure without a known code', () => {
	it('401 from a wrong address points at the Base URL as well as the key', () => {
		const result = explainFailure(apiError(401, undefined), request);
		expect(result.message).toBe('Unimsg did not accept the API key');
		expect(result.description).toContain('https://unimsg.test/api/public/v1');
	});

	it('403 without an envelope still names the likely scope', () => {
		const result = explainFailure(apiError(403, undefined), request);
		expect(result.message).toContain('messages:send');
	});

	it('an HTML 404 suggests a wrong Base URL', () => {
		const result = explainFailure(apiError(404, undefined), { ...request, method: 'GET' });
		expect(result.message).toContain('GET /messages');
		expect(result.description).toContain('/api/public/v1');
	});

	it.each([500, 502, 504])(
		'%s is not blamed on the workflow, and suggests Retry On Fail',
		(status) => {
			const result = explainFailure(apiError(status, undefined), request);
			expect(result.message).toBe(`Unimsg had a problem (HTTP ${status})`);
			expect(result.description).toContain('Retry On Fail');
		},
	);

	it('503 says unavailable', () => {
		expect(explainFailure(apiError(503, undefined), request).message).toBe(
			'Unimsg is temporarily unavailable',
		);
	});

	it('reads the body from a nested cause, as a string', () => {
		const result = explainFailure(
			{
				cause: {
					response: {
						status: 403,
						data: '{"error":{"code":"insufficient_scope","message":"x"}}',
					},
				},
			},
			request,
		);
		expect(result.message).toContain('messages:send');
	});
});

describe('explainFailure when nothing answered', () => {
	it.each([
		['ENOTFOUND', /Base URL/],
		['ECONNREFUSED', /Nothing answered/],
		['ETIMEDOUT', /Retry On Fail/],
		['ERR_INVALID_URL', /app\.unimsg\.io/],
		['DEPTH_ZERO_SELF_SIGNED_CERT', /self-signed/],
		['CERT_HAS_EXPIRED', /expired/],
	])('%s', (code, advice) => {
		const result = explainFailure(Object.assign(new Error('boom'), { code }), request);
		expect(result.message).toBe('Could not reach Unimsg at https://unimsg.test/api/public/v1');
		expect(result.description).toMatch(advice);
		expect(result.httpCode).toBeUndefined();
	});

	it('finds the code on the cause too', () => {
		const result = explainFailure(
			Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } }),
			request,
		);
		expect(result.description).toMatch(/Nothing answered/);
	});

	it('keeps the original message for an error it cannot classify', () => {
		const result = explainFailure(new Error('weird'), request);
		expect(result.message).toBe('Could not complete the request to Unimsg: weird');
	});
});
