import { describe, expect, it } from 'vitest';

import { Unimsg } from '../nodes/Unimsg/Unimsg.node';
import { fakeContext, route } from './helpers';

async function run(options: Parameters<typeof fakeContext>[0]) {
	const ctx = fakeContext(options);
	const result = await new Unimsg().execute.call(ctx as never);
	return { ctx, out: result[0].map((item) => item.json) };
}

const C1 = '11111111-1111-4111-8111-111111111111';

describe('Unimsg: message', () => {
	const send = {
		resource: 'message',
		operation: 'send',
		channelAccountId: 'acc-1',
		recipient: ' +989121234567 ',
		messageType: 'text',
		content: 'Hello',
		options: {},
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
				caption: 'Your receipt',
				options: {
					idempotencyKey: 'order-42',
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

	it('builds a location from plain fields', async () => {
		const { ctx } = await run({
			params: {
				...send,
				messageType: 'location',
				latitude: 35.7,
				longitude: 51.4,
				locationName: 'HQ',
			},
			handler: () => ({ id: 'm3' }),
		});
		expect(ctx.requests[0].body).toMatchObject({
			message_type: 'location',
			metadata: { latitude: 35.7, longitude: 51.4, name: 'HQ' },
		});
	});

	it('does not read fields n8n hides for the chosen type', async () => {
		// getNodeParameter falls back to null for them; the text message must stay clean.
		const { ctx } = await run({ params: send, handler: () => ({ id: 'm4' }) });
		expect(ctx.requests[0].body).not.toHaveProperty('metadata');
	});

	it('rejects an incomplete form before calling the API', async () => {
		const ctx = fakeContext({
			params: { ...send, messageType: 'poll', question: 'Tea?', pollOptions: ['Yes'] },
		});
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/at least 2 answers/);
		expect(ctx.requests).toHaveLength(0);
	});

	it('Reply answers on the channel and contact of the original message', async () => {
		const { ctx, out } = await run({
			params: { resource: 'message', operation: 'reply', messageId: 'm9', content: ' Thanks ' },
			handler: route({
				'GET /messages/m9': () => ({
					id: 'm9',
					channel_account_id: 'acc-9',
					contact_id: C1,
				}),
				'POST /messages': () => ({ id: 'm10' }),
			}),
		});
		expect(out).toEqual([{ id: 'm10' }]);
		expect(ctx.requests[1].body).toEqual({
			channel_account_id: 'acc-9',
			contact_id_or_identity: C1,
			message_type: 'text',
			content: 'Thanks',
			reply_to_message_id: 'm9',
		});
	});

	it('Reply explains when the message has no contact', async () => {
		const ctx = fakeContext({
			params: { resource: 'message', operation: 'reply', messageId: 'm9', content: 'x' },
			handler: () => ({ id: 'm9' }),
		});
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/no contact to reply to/);
	});

	it('lists messages, finding the contact by phone number, and follows the cursor', async () => {
		const { ctx, out } = await run({
			params: {
				resource: 'message',
				operation: 'getAll',
				returnAll: true,
				filters: { direction: 'inbound', contactId: '+98 912 123 4567', channelAccountId: 'acc-1' },
			},
			handler: (r) => {
				if (new URL(r.url).pathname.endsWith('/contacts')) {
					return { items: [{ id: C1, phone: '+989121234567' }] };
				}
				return r.qs?.cursor
					? { items: [{ id: 'b' }], next_cursor: null }
					: { items: [{ id: 'a' }], next_cursor: 'next' };
			},
		});
		expect(out.map((m) => m.id)).toEqual(['a', 'b']);
		expect(ctx.requests[1].qs).toMatchObject({
			direction: 'inbound',
			contact_id: C1,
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
	it('Add Tags takes an email, reads the contact and writes back the merged tags', async () => {
		const { ctx, out } = await run({
			params: {
				resource: 'contact',
				operation: 'addTags',
				contactId: 'ann@example.com',
				tagList: 'vip, new',
			},
			handler: route({
				'GET /contacts': () => ({ items: [{ id: C1, email: 'Ann@example.com' }] }),
				[`GET /contacts/${C1}`]: () => ({ id: C1, tags: ['new', 'old'] }),
				[`PATCH /contacts/${C1}`]: (r) => ({ id: C1, ...(r.body as object) }),
			}),
		});
		expect(ctx.requests[0].qs).toMatchObject({ search: 'ann@example.com' });
		expect(ctx.requests[2].body).toEqual({ tags: ['new', 'old', 'vip'] });
		expect(out[0].tags).toEqual(['new', 'old', 'vip']);
	});

	it('Remove Tags keeps the others, and tolerates a contact with no tags', async () => {
		const { ctx } = await run({
			params: { resource: 'contact', operation: 'removeTags', contactId: C1, tagList: 'old' },
			handler: route({
				[`GET /contacts/${C1}`]: () => ({ id: C1 }),
				[`PATCH /contacts/${C1}`]: () => ({ id: C1 }),
			}),
		});
		expect(ctx.requests[1].body).toEqual({ tags: [] });
	});

	it('says so when no contact has that email', async () => {
		const ctx = fakeContext({
			params: { resource: 'contact', operation: 'get', contactId: 'nobody@example.com' },
			handler: route({
				'GET /contacts': () => ({ items: [{ id: 'x', email: 'other@example.com' }] }),
			}),
		});
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/No contact found/);
	});

	it('rejects a name where an ID, email or phone is needed', async () => {
		const ctx = fakeContext({
			params: { resource: 'contact', operation: 'get', contactId: 'Ann' },
		});
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/contact ID, an email/);
		expect(ctx.requests).toHaveLength(0);
	});

	it('Create uses the top-level fields', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contact',
				operation: 'create',
				firstName: 'Ann',
				lastName: '',
				email: '',
				phone: '+989121234567',
				additionalFields: { tags: 'lead' },
			},
			handler: () => ({ id: 'new' }),
		});
		expect(ctx.requests[0].body).toEqual({
			first_name: 'Ann',
			phone: '+989121234567',
			tags: ['lead'],
		});
	});

	it('Create or Update updates the contact whose email matches exactly', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contact',
				operation: 'upsert',
				emailOrPhone: 'ann@example.com',
				firstName: 'Ann',
				additionalFields: {},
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
		expect(ctx.requests[1].body).toEqual({ first_name: 'Ann' });
	});

	it('Create or Update creates the contact, with the phone, when nothing matches', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contact',
				operation: 'upsert',
				emailOrPhone: '+989121234567',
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
			params: { resource: 'contact', operation: 'update', contactId: C1, updateFields: {} },
		});
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/at least one field/);
		expect(ctx.requests).toHaveLength(0);
	});

	it('Delete reports what it deleted (the API answers 204)', async () => {
		const { out } = await run({
			params: { resource: 'contact', operation: 'delete', contactId: C1 },
			handler: () => '',
		});
		expect(out).toEqual([{ deleted: true, id: C1 }]);
	});

	it('Get Many pages contacts by offset with the search text', async () => {
		const { ctx, out } = await run({
			params: { resource: 'contact', operation: 'getAll', returnAll: true, search: 'ann' },
			handler: () => ({ items: [{ id: 'c1' }], next_cursor: null }),
		});
		expect(out).toEqual([{ id: 'c1' }]);
		expect(ctx.requests[0].qs).toMatchObject({ search: 'ann', offset: 0, limit: 100 });
	});
});

describe('Unimsg: contact channels, conversations, members, channel accounts', () => {
	const identities = {
		items: [
			{ id: 'i1', identifier_value: '+989121234567' },
			{ id: 'i2', identifier_value: '@ann' },
		],
	};

	it('opts a channel address out, found by its phone number', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contactIdentity',
				operation: 'optOut',
				contactId: C1,
				identity: '+98 912 123 4567',
			},
			handler: (r) => (r.method === 'GET' ? identities : { id: 'i1', status: 'opted_out' }),
		});
		expect(ctx.requests[1]).toMatchObject({
			method: 'POST',
			url: `https://unimsg.test/api/public/v1/contacts/${C1}/identities/i1/opt-out`,
		});
	});

	it('adds a channel address', async () => {
		const { ctx } = await run({
			params: {
				resource: 'contactIdentity',
				operation: 'add',
				contactId: C1,
				channelType: 'baileys',
				identifierValue: ' +989121234567 ',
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

	it('lists the workspace members', async () => {
		const { ctx, out } = await run({
			params: { resource: 'member', operation: 'getAll', returnAll: true },
			handler: () => ({ items: [{ id: 'u1', display_name: 'Sara' }] }),
		});
		expect(out).toEqual([{ id: 'u1', display_name: 'Sara' }]);
		expect(ctx.requests[0].url).toMatch(/\/members\?|\/members$/);
	});

	it('reads a send budget', async () => {
		const { ctx, out } = await run({
			params: { resource: 'channelAccount', operation: 'getSendBudget', accountId: 'acc-1' },
			handler: () => ({ cap: 250, used: 10 }),
		});
		expect(out).toEqual([{ cap: 250, used: 10 }]);
		expect(ctx.requests[0].url).toMatch(/\/channel-accounts\/acc-1\/send-budget$/);
	});

	it('shows channel names people know in the channel lists', async () => {
		const node = new Unimsg();
		const ctx = fakeContext({
			handler: () => ({
				items: [
					{ id: 'a', name: 'Support', channel_type: 'baileys', identifier: '+98' },
					{ id: 'b', name: 'News', channel_type: 'telego' },
				],
			}),
		});
		const accounts = await node.methods.loadOptions.getChannelAccounts.call(ctx as never);
		expect(accounts.map((o) => o.name)).toEqual(['Support (WhatsApp)', 'News (Telegram)']);
		const types = await node.methods.loadOptions.getChannelTypes.call(ctx as never);
		expect(types).toEqual([
			{ name: 'Telegram', value: 'telego' },
			{ name: 'WhatsApp', value: 'baileys' },
		]);
	});
});

describe('Unimsg: errors', () => {
	const params = { resource: 'contact', operation: 'get', contactId: C1 };
	const apiFailure =
		(status: number, code: string, message: string, extra: object = {}) =>
		() => {
			throw Object.assign(new Error(`Request failed with status code ${status}`), {
				response: {
					status,
					data: { error: { code, message, request_id: 'req-1', ...extra } },
					headers: {},
				},
			});
		};
	const fail = async (handler: () => unknown, p: Record<string, unknown> = params) => {
		const ctx = fakeContext({ params: p, handler });
		return (await new Unimsg().execute.call(ctx as never).catch((e: unknown) => e)) as Error & {
			description?: string;
			httpCode?: string;
		};
	};

	it('says what the key lacks, from the endpoint that failed', async () => {
		const error = await fail(
			apiFailure(403, 'insufficient_scope', 'API key lacks the required scope.'),
		);
		expect(error.message).toBe(
			'This API key is not allowed to do that: it needs the contacts:read scope',
		);
		expect(error.description).toContain('API Keys');
		expect(error.description).toContain('Request ID: req-1');
		expect(error.httpCode).toBe('403');
	});

	it('names the write scope when the failing call is a write', async () => {
		const error = await fail(apiFailure(403, 'insufficient_scope', 'x'), {
			resource: 'contact',
			operation: 'delete',
			contactId: C1,
		});
		expect(error.message).toContain('contacts:write');
	});

	it('explains a missing contact in the words of the thing it was looking for', async () => {
		const error = await fail(apiFailure(404, 'not_found', 'Resource not found.'));
		expect(error.message).toBe('That contact was not found');
	});

	it('names the Base URL when nothing answers, in our words rather than n8n’s', async () => {
		const error = await fail(() => {
			throw Object.assign(new Error('getaddrinfo ENOTFOUND unimsg.test'), { code: 'ENOTFOUND' });
		});
		expect(error.message).toBe('Could not reach Unimsg at https://unimsg.test/api/public/v1');
		expect(error.description).toContain('Base URL');
	});

	it('never leaks the key', async () => {
		const error = await fail(apiFailure(500, 'internal_error', 'Internal error.'));
		expect(JSON.stringify({ m: error.message, ...error })).not.toContain('umk_test_secret');
	});

	it('continues on fail with the message, the advice, the status and the code', async () => {
		const ctx = fakeContext({
			params,
			handler: apiFailure(403, 'insufficient_scope', 'API key lacks the required scope.'),
			continueOnFail: true,
		});
		const result = await new Unimsg().execute.call(ctx as never);
		expect(result[0]).toHaveLength(1);
		expect(result[0][0].json).toMatchObject({
			error: expect.stringContaining('contacts:read'),
			description: expect.stringContaining('Request ID: req-1'),
			status: 403,
			code: 'insufficient_scope',
			request_id: 'req-1',
		});
		expect(result[0][0].pairedItem).toEqual({ item: 0 });
	});

	it('says which item failed', async () => {
		const ctx = fakeContext({ params, handler: apiFailure(500, 'internal_error', 'x') });
		const error = (await new Unimsg().execute.call(ctx as never).catch((e: unknown) => e)) as {
			context: { itemIndex?: number };
		};
		expect(error.context.itemIndex).toBe(0);
	});

	it('reports an unexpected error as this node’s own error, with its message', async () => {
		const ctx = fakeContext({
			params: { ...params, operation: 'nope' },
		});
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(
			/Unknown operation: nope/,
		);
	});

	it('tells the user when the credential has no Base URL', async () => {
		const ctx = fakeContext({ params });
		ctx.getCredentials.mockResolvedValue({ apiKey: 'k', baseUrl: '' });
		await expect(new Unimsg().execute.call(ctx as never)).rejects.toThrow(/no Base URL/);
	});
});
