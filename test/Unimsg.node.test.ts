import { describe, expect, it } from 'vitest';

import { Unimsg } from '../nodes/Unimsg/Unimsg.node';
import { fakeContext, route } from './helpers';

async function run(options: Parameters<typeof fakeContext>[0]) {
	const ctx = fakeContext(options);
	const result = await new Unimsg().execute.call(ctx as never);
	return { ctx, out: result[0].map((item) => item.json) };
}

describe('Unimsg: message', () => {
	const send = {
		resource: 'message',
		operation: 'send',
		channelAccountId: 'acc-1',
		recipient: ' +989121234567 ',
		messageType: 'text',
		content: 'Hello',
		additionalFields: {},
	};

	it('sends text with a stable Idempotency-Key', async () => {
		const { ctx, out } = await run({
			params: send,
			handler: route({ 'POST /messages': () => ({ id: 'm1', status: 'pending' }) }),
		});
		expect(out).toEqual([{ id: 'm1', status: 'pending' }]);
		expect(ctx.requests[0].body).toEqual({
			channel_account_id: 'acc-1',
			contact_id_or_identity: '+989121234567',
			message_type: 'text',
			content: 'Hello',
		});
		// Same execution, node and item → same key, so a retried step cannot send twice.
		expect(ctx.requests[0].headers).toEqual({ 'Idempotency-Key': 'n8n:exec-1:node-1:0' });
	});

	it('uses an explicit idempotency key, delivery policy, caption and reply', async () => {
		const { ctx } = await run({
			params: {
				...send,
				messageType: 'image',
				mediaUrl: ' https://x.test/a.jpg ',
				additionalFields: {
					idempotencyKey: 'order-42',
					caption: 'Your receipt',
					replyToMessageId: 'm0',
					deadlineSeconds: 120,
					onLimit: 'reject',
				},
			},
			handler: () => ({ id: 'm2' }),
		});
		expect(ctx.requests[0].headers).toEqual({ 'Idempotency-Key': 'order-42' });
		expect(ctx.requests[0].body).toMatchObject({
			message_type: 'image',
			media_url: 'https://x.test/a.jpg',
			caption: 'Your receipt',
			reply_to_message_id: 'm0',
			delivery: { deadline_seconds: 120, on_limit: 'reject' },
		});
		expect(ctx.requests[0].body).not.toHaveProperty('content');
	});

	it('parses structured metadata from a JSON string', async () => {
		const { ctx } = await run({
			params: { ...send, messageType: 'location', metadata: '{"latitude":35.7,"longitude":51.4}' },
			handler: () => ({ id: 'm3' }),
		});
		expect(ctx.requests[0].body).toMatchObject({
			message_type: 'location',
			metadata: { latitude: 35.7, longitude: 51.4 },
		});
	});

	it.each(['{}', '[1]', 'not json', '"text"'])(
		'rejects metadata %s before calling the API',
		async (metadata) => {
			const ctx = fakeContext({ params: { ...send, messageType: 'poll', metadata } });
			await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/Metadata/);
			expect(ctx.requests).toHaveLength(0);
		},
	);

	it('lists messages with filters and follows the cursor', async () => {
		const { ctx, out } = await run({
			params: {
				resource: 'message',
				operation: 'getAll',
				returnAll: true,
				filters: { direction: 'inbound', contactId: 'c1', channelAccountId: 'acc-1' },
			},
			handler: (r) =>
				r.qs?.cursor
					? { items: [{ id: 'b' }], next_cursor: null }
					: { items: [{ id: 'a' }], next_cursor: 'next' },
		});
		expect(out.map((m) => m.id)).toEqual(['a', 'b']);
		expect(ctx.requests[0].qs).toMatchObject({
			direction: 'inbound',
			contact_id: 'c1',
			channel_account_id: 'acc-1',
		});
	});

	it('url-encodes ids taken from expressions', async () => {
		const { ctx } = await run({
			params: { resource: 'message', operation: 'get', messageId: 'a/b?c' },
			handler: () => ({ id: 'x' }),
		});
		expect(ctx.requests[0].url).toBe('https://unimsg.test/api/public/v1/messages/a%2Fb%3Fc');
	});
});

describe('Unimsg: contact', () => {
	it('Add Tags reads the contact and writes back the merged tags', async () => {
		const { ctx, out } = await run({
			params: { resource: 'contact', operation: 'addTags', contactId: 'c1', tagList: 'vip, new' },
			handler: route({
				'GET /contacts/c1': () => ({ id: 'c1', tags: ['new', 'old'] }),
				'PATCH /contacts/c1': (r) => ({ id: 'c1', ...(r.body as object) }),
			}),
		});
		expect(ctx.requests[1].body).toEqual({ tags: ['new', 'old', 'vip'] });
		expect(out[0].tags).toEqual(['new', 'old', 'vip']);
	});

	it('Remove Tags keeps the others, and tolerates a contact with no tags', async () => {
		const { ctx } = await run({
			params: { resource: 'contact', operation: 'removeTags', contactId: 'c1', tagList: 'old' },
			handler: route({
				'GET /contacts/c1': () => ({ id: 'c1' }),
				'PATCH /contacts/c1': () => ({ id: 'c1' }),
			}),
		});
		expect(ctx.requests[1].body).toEqual({ tags: [] });
	});

	it('Create or Update updates the contact whose email matches exactly', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contact',
				operation: 'upsert',
				matchBy: 'email',
				email: 'ann@example.com',
				additionalFields: { firstName: 'Ann' },
			},
			handler: route({
				// A search hit that is only a partial match must not be updated.
				'GET /contacts': () => ({
					items: [
						{ id: 'other', email: 'joann@example.com' },
						{ id: 'c1', email: 'Ann@Example.com' },
					],
					next_cursor: null,
				}),
				'PATCH /contacts/c1': () => ({ id: 'c1' }),
			}),
		});
		expect(ctx.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
			'GET /api/public/v1/contacts',
			'PATCH /api/public/v1/contacts/c1',
		]);
		expect(ctx.requests[0].qs).toMatchObject({ search: 'ann@example.com' });
		expect(ctx.requests[1].body).toEqual({ first_name: 'Ann' });
	});

	it('Create or Update creates the contact when nothing matches', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contact',
				operation: 'upsert',
				matchBy: 'phone',
				phone: '+989121234567',
				additionalFields: { tags: 'lead' },
			},
			handler: route({
				'GET /contacts': () => ({ items: [], next_cursor: null }),
				'POST /contacts': () => ({ id: 'new' }),
			}),
		});
		expect(ctx.requests[1].body).toEqual({ phone: '+989121234567', tags: ['lead'] });
	});

	it('Update refuses an empty update instead of sending a no-op', async () => {
		const ctx = fakeContext({
			params: { resource: 'contact', operation: 'update', contactId: 'c1', updateFields: {} },
		});
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/at least one field/);
		expect(ctx.requests).toHaveLength(0);
	});

	it('Delete reports what it deleted (the API answers 204)', async () => {
		const { out } = await run({
			params: { resource: 'contact', operation: 'delete', contactId: 'c1' },
			handler: () => '',
		});
		expect(out).toEqual([{ deleted: true, id: 'c1' }]);
	});

	it('Get Many pages contacts by offset with the search filter', async () => {
		const { ctx, out } = await run({
			params: {
				resource: 'contact',
				operation: 'getAll',
				returnAll: true,
				filters: { search: 'ann' },
			},
			handler: () => ({ items: [{ id: 'c1' }], next_cursor: null }),
		});
		expect(out).toEqual([{ id: 'c1' }]);
		expect(ctx.requests[0].qs).toMatchObject({ search: 'ann', offset: 0, limit: 100 });
	});
});

describe('Unimsg: identities, conversations, channels', () => {
	it('opts an identity out', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contactIdentity',
				operation: 'optOut',
				contactId: 'c1',
				identityId: 'i1',
			},
			handler: () => ({ id: 'i1', status: 'opted_out' }),
		});
		expect(ctx.requests[0]).toMatchObject({
			method: 'POST',
			url: 'https://unimsg.test/api/public/v1/contacts/c1/identities/i1/opt-out',
		});
	});

	it('adds an identity, deriving the type from the channel when not given', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contactIdentity',
				operation: 'add',
				contactId: 'c1',
				channelType: 'baileys',
				identifierValue: ' +989121234567 ',
				identifierType: '',
			},
			handler: () => ({ id: 'i2' }),
		});
		expect(ctx.requests[0].body).toEqual({
			channel_type: 'baileys',
			identifier_value: '+989121234567',
		});
	});

	it('lists conversations filtered by status', async () => {
		const { ctx } = await run({
			params: {
				resource: 'conversation',
				operation: 'getAll',
				returnAll: false,
				limit: 5,
				filters: { status: 'open' },
			},
			handler: () => ({ items: [], next_cursor: null }),
		});
		expect(ctx.requests[0].qs).toMatchObject({ status: 'open', limit: 5 });
	});

	it('reads a send budget', async () => {
		const { ctx, out } = await run({
			params: { resource: 'channelAccount', operation: 'getSendBudget', accountId: 'acc-1' },
			handler: () => ({ cap: 250, used: 10 }),
		});
		expect(out).toEqual([{ cap: 250, used: 10 }]);
		expect(ctx.requests[0].url).toMatch(/\/channel-accounts\/acc-1\/send-budget$/);
	});
});

describe('Unimsg: errors', () => {
	const params = { resource: 'contact', operation: 'get', contactId: 'c1' };
	const failing = () => {
		throw Object.assign(new Error('Request failed'), {
			response: { body: { error: { code: 'not_found', message: 'contact not found' } } },
			httpCode: '404',
		});
	};

	it('surfaces the API error message and code, never the key', async () => {
		const ctx = fakeContext({ params, handler: failing });
		const error = await new Unimsg().execute.call(ctx as never).catch((e: Error) => e);
		expect(error).toBeInstanceOf(Error);
		const text = JSON.stringify({ message: (error as Error).message, ...(error as object) });
		expect(text).toContain('contact not found');
		expect(text).not.toContain('umk_test_secret');
	});

	it('continues on fail with the error message on that item', async () => {
		const ctx = fakeContext({ params, handler: failing, continueOnFail: true });
		const result = await new Unimsg().execute.call(ctx as never);
		expect(result[0]).toHaveLength(1);
		expect(result[0][0].json.error).toContain('contact not found');
		expect(result[0][0].pairedItem).toEqual({ item: 0 });
	});
});
