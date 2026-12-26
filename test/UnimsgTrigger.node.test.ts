import { createHmac } from 'crypto';
import { describe, expect, it, vi } from 'vitest';

import { UnimsgTrigger, endpointUrl } from '../nodes/UnimsgTrigger/UnimsgTrigger.node';
import { fakeContext, route } from './helpers';

const secretBytes = Buffer.from('0123456789abcdef0123456789abcdef');
const secret = `whsec_${secretBytes.toString('base64')}`;
const hooks = new UnimsgTrigger().webhookMethods.default;
const WEBHOOK = 'https://n8n.test/webhook/abc';

function apiMock() {
	const created: Array<{ id: string; url: string }> = [];
	const deleted: string[] = [];
	const handler = (request: { method?: string; url: string; body?: unknown }) => {
		const path = new URL(request.url).pathname.replace('/api/public/v1', '');
		if (request.method === 'POST' && path === '/webhooks/endpoints') {
			const body = request.body as { url: string };
			const id = `ep-${created.length + 1}`;
			created.push({ id, url: body.url });
			return { id, url: body.url, disabled: false };
		}
		if (request.method === 'GET' && path.endsWith('/secret')) return { secret };
		if (request.method === 'GET' && path === '/webhooks/endpoints') {
			return {
				items: created
					.filter((c) => !deleted.includes(c.id))
					.map((c) => ({ ...c, disabled: false })),
			};
		}
		if (request.method === 'DELETE') {
			deleted.push(path.split('/').pop() as string);
			return '';
		}
		throw new Error(`Unexpected ${request.method} ${path}`);
	};
	return { created, deleted, handler };
}

describe('Unimsg Trigger lifecycle', () => {
	it('registers one endpoint per event, each carrying its event in the URL', async () => {
		const api = apiMock();
		const ctx = fakeContext({
			params: { events: ['message.created', 'contact.updated'] },
			handler: api.handler,
		});
		await expect(hooks.create.call(ctx as never)).resolves.toBe(true);

		const posted = ctx.requests.filter((r) => r.method === 'POST').map((r) => r.body);
		expect(posted).toEqual([
			expect.objectContaining({
				url: `${WEBHOOK}?event=message.created`,
				event_types: ['message.created'],
			}),
			expect.objectContaining({
				url: `${WEBHOOK}?event=contact.updated`,
				event_types: ['contact.updated'],
			}),
		]);
		expect(ctx.staticData.endpoints).toEqual({
			'message.created': { id: 'ep-1', secret },
			'contact.updated': { id: 'ep-2', secret },
		});
	});

	it('checkExists is true only while every endpoint is still registered with the right URL', async () => {
		const api = apiMock();
		const ctx = fakeContext({ params: { events: ['message.created'] }, handler: api.handler });
		expect(await hooks.checkExists.call(ctx as never)).toBe(false); // nothing created yet
		await hooks.create.call(ctx as never);
		expect(await hooks.checkExists.call(ctx as never)).toBe(true);

		api.deleted.push('ep-1'); // removed on the Unimsg side
		expect(await hooks.checkExists.call(ctx as never)).toBe(false);
	});

	it('checkExists is false when the selected events changed', async () => {
		const api = apiMock();
		const ctx = fakeContext({ params: { events: ['message.created'] }, handler: api.handler });
		await hooks.create.call(ctx as never);
		const changed = fakeContext({
			params: { events: ['message.created', 'message.read'] },
			handler: api.handler,
			staticData: ctx.staticData,
		});
		expect(await hooks.checkExists.call(changed as never)).toBe(false);
	});

	it('create replaces endpoints left by an earlier activation instead of duplicating them', async () => {
		const api = apiMock();
		const ctx = fakeContext({ params: { events: ['message.created'] }, handler: api.handler });
		await hooks.create.call(ctx as never);
		await hooks.create.call(ctx as never);
		expect(api.deleted).toEqual(['ep-1']);
		expect(ctx.staticData.endpoints).toEqual({ 'message.created': { id: 'ep-2', secret } });
	});

	it('rolls back what it created when a later step fails', async () => {
		const api = apiMock();
		let posts = 0;
		const ctx = fakeContext({
			params: { events: ['message.created', 'message.read'] },
			handler: (r) => {
				if (r.method === 'POST' && ++posts === 2) throw new Error('boom');
				return api.handler(r as never);
			},
		});
		await expect(hooks.create.call(ctx as never)).rejects.toThrow();
		expect(api.deleted).toEqual(['ep-1']);
		expect(ctx.staticData.endpoints).toBeUndefined();
	});

	const rejected = (status: number, code: string, message: string) => () => {
		throw Object.assign(new Error(`Request failed with status code ${status}`), {
			response: { status, data: { error: { code, message, request_id: 'req-9' } }, headers: {} },
		});
	};

	it('explains a 403 on activation: the key needs webhooks:manage', async () => {
		const ctx = fakeContext({
			params: { events: ['message.created'] },
			handler: rejected(403, 'insufficient_scope', 'API key lacks the required scope.'),
		});
		const error = (await hooks.create.call(ctx as never).catch((e: unknown) => e)) as Error;
		expect(error.message).toContain('webhooks:manage');
	});

	it('explains a refused webhook address (400/422): public https only, and what to set', async () => {
		const ctx = fakeContext({
			params: { events: ['message.created'] },
			handler: rejected(400, 'validation_failed', 'Invalid input.'),
		});
		const error = (await hooks.create.call(ctx as never).catch((e: unknown) => e)) as Error & {
			description?: string;
		};
		expect(error.message).toBe('Unimsg did not accept the webhook address of this workflow');
		expect(error.description).toContain('https://');
		expect(error.description).toContain('WEBHOOK_URL');
		expect(error.description).toContain('https://n8n.test/webhook/abc');
		expect(error.description).toContain('Request ID: req-9');
	});

	it('does not blame the address for a 422 with another code', async () => {
		const ctx = fakeContext({
			params: { events: ['message.created'] },
			handler: rejected(422, 'media_not_allowed', 'nope'),
		});
		const error = (await hooks.create.call(ctx as never).catch((e: unknown) => e)) as Error;
		expect(error.message).not.toContain('webhook address');
	});

	it('does not blame the address for other failures on activation', async () => {
		const ctx = fakeContext({
			params: { events: ['message.created'] },
			handler: rejected(500, 'internal_error', 'Internal error.'),
		});
		const error = (await hooks.create.call(ctx as never).catch((e: unknown) => e)) as Error;
		expect(error.message).toBe('Unimsg had a problem (HTTP 500)');
	});

	it('delete removes the endpoints and forgets them; a 404 counts as already gone', async () => {
		const api = apiMock();
		const ctx = fakeContext({ params: { events: ['message.created'] }, handler: api.handler });
		await hooks.create.call(ctx as never);
		await expect(hooks.delete.call(ctx as never)).resolves.toBe(true);
		expect(api.deleted).toEqual(['ep-1']);
		expect(ctx.staticData.endpoints).toBeUndefined();

		// Nothing left to delete: no request, no error.
		const before = ctx.requests.length;
		await expect(hooks.delete.call(ctx as never)).resolves.toBe(true);
		expect(ctx.requests).toHaveLength(before);
	});
});

describe('Unimsg Trigger webhook', () => {
	const body = JSON.stringify({ id: 'msg-1', channel_account_id: 'acc-1', content: 'hi' });
	const now = () => Math.floor(Date.now() / 1000);

	function delivery(
		over: {
			event?: string;
			options?: object;
			signWith?: Buffer;
			timestamp?: number;
			rawBody?: Buffer | undefined;
		} = {},
	) {
		const timestamp = over.timestamp ?? now();
		const signature = createHmac('sha256', over.signWith ?? secretBytes)
			.update(`msg_1.${timestamp}.${body}`)
			.digest('base64');
		const res = { status: vi.fn().mockReturnThis(), send: vi.fn() };
		const ctx = {
			...fakeContext({
				params: { events: ['message.created'], options: over.options ?? {} },
				staticData: { endpoints: { 'message.created': { id: 'ep-1', secret } } },
			}),
			getRequestObject: () => ({ rawBody: 'rawBody' in over ? over.rawBody : Buffer.from(body) }),
			getResponseObject: () => res,
			getQueryData: () => ({ event: over.event ?? 'message.created' }),
			getHeaderData: () => ({
				'svix-id': 'msg_1',
				'svix-timestamp': String(timestamp),
				'svix-signature': `v1,${signature}`,
			}),
			getBodyData: () => JSON.parse(body),
		};
		return { ctx, res };
	}

	it('starts the workflow flat: the event name next to the payload fields', async () => {
		const { ctx } = delivery();
		const result = await new UnimsgTrigger().webhook.call(ctx as never);
		expect(result.workflowData?.[0][0].json).toEqual({
			event: 'message.created',
			...JSON.parse(body),
		});
	});

	it('rejects a delivery signed with another secret, without starting the workflow', async () => {
		const { ctx, res } = delivery({ signWith: Buffer.from('another secret another secret..') });
		const result = await new UnimsgTrigger().webhook.call(ctx as never);
		expect(res.status).toHaveBeenCalledWith(401);
		expect(result).toEqual({ noWebhookResponse: true });
	});

	it('rejects a replayed delivery outside the timestamp window', async () => {
		const { ctx, res } = delivery({ timestamp: now() - 3600 });
		await new UnimsgTrigger().webhook.call(ctx as never);
		expect(res.status).toHaveBeenCalledWith(401);
	});

	it('rejects when the raw body is unavailable rather than skipping the check', async () => {
		const { ctx, res } = delivery({ rawBody: undefined });
		const result = await new UnimsgTrigger().webhook.call(ctx as never);
		expect(res.status).toHaveBeenCalledWith(401);
		expect(result.workflowData).toBeUndefined();
	});

	it.each(['contact.created', '', 'message.created&x=1'])(
		'answers 404 for the unknown event %j',
		async (event) => {
			const { ctx, res } = delivery({ event });
			const result = await new UnimsgTrigger().webhook.call(ctx as never);
			expect(res.status).toHaveBeenCalledWith(404);
			expect(result.workflowData).toBeUndefined();
		},
	);

	it('ignores events from channel accounts outside the filter, but passes the rest', async () => {
		const blocked = delivery({ options: { channelAccountIds: ['acc-2'] } });
		const ignored = await new UnimsgTrigger().webhook.call(blocked.ctx as never);
		expect(ignored.workflowData).toBeUndefined();
		expect(ignored.webhookResponse).toBe('Ignored');

		const allowed = delivery({ options: { channelAccountIds: ['acc-1'] } });
		expect(
			(await new UnimsgTrigger().webhook.call(allowed.ctx as never)).workflowData,
		).toBeDefined();
	});
});

describe('endpointUrl', () => {
	it('encodes the event name', () => {
		expect(endpointUrl(WEBHOOK, 'message.created')).toBe(`${WEBHOOK}?event=message.created`);
		expect(endpointUrl(WEBHOOK, 'a&b')).toBe(`${WEBHOOK}?event=a%26b`);
	});
});

// `route` is shared with the action tests; referenced so the helper stays exported for both.
void route;
