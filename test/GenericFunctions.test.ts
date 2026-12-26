import { describe, expect, it } from 'vitest';

import {
	buildContactBody,
	contactMatches,
	mergeTags,
	sameEmail,
	samePhone,
	splitList,
	unimsgApiRequest,
	unimsgApiRequestAllItems,
} from '../nodes/Unimsg/GenericFunctions';
import { fakeContext } from './helpers';

describe('tags', () => {
	it('splits, trims and de-duplicates', () => {
		expect(splitList(' vip, newsletter ,,vip ')).toEqual(['vip', 'newsletter']);
		expect(splitList('')).toEqual([]);
	});

	it('adds without duplicating and keeps existing order', () => {
		expect(mergeTags(['a', 'b'], ['b', 'c'], [])).toEqual(['a', 'b', 'c']);
	});

	it('removes only the named tags', () => {
		expect(mergeTags(['a', 'b', 'c'], [], ['b', 'zzz'])).toEqual(['a', 'c']);
	});
});

describe('matching', () => {
	it('compares phones by digits and emails case-insensitively', () => {
		expect(samePhone('+98 912 123 4567', '989121234567')).toBe(true);
		expect(samePhone('', '')).toBe(false);
		expect(sameEmail(' Ann@Example.com ', 'ann@example.com')).toBe(true);
		expect(sameEmail(undefined, undefined)).toBe(false);
	});

	it('matches on the contact field or on a channel identity of that type', () => {
		const contact = {
			email: '',
			phone: '',
			identities: [
				{ identifier_type: 'phone', identifier_value: '+989121234567' },
				{ identifier_type: 'username', identifier_value: '+989121234567' },
			],
		};
		expect(contactMatches(contact, 'phone', '0989121234567'.slice(1))).toBe(true);
		expect(contactMatches(contact, 'email', '+989121234567')).toBe(false);
		expect(contactMatches({ email: 'a@b.co' }, 'email', 'A@B.CO')).toBe(true);
	});
});

describe('buildContactBody', () => {
	it('maps fields to API names and drops empty ones', () => {
		expect(
			buildContactBody({
				firstName: ' Ann ',
				lastName: '',
				email: 'ann@example.com',
				tags: 'vip, vip, news',
				customFields: {
					field: [
						{ name: 'plan', value: 'pro' },
						{ name: ' ', value: 'x' },
					],
				},
				identities: { identity: [{ channelType: 'baileys', identifierValue: '+989121234567' }] },
			}),
		).toEqual({
			first_name: 'Ann',
			email: 'ann@example.com',
			tags: ['vip', 'news'],
			custom_fields: { plan: 'pro' },
			identities: [{ channel_type: 'baileys', identifier_value: '+989121234567' }],
		});
	});

	it('returns an empty body when nothing is set, so an update cannot blank fields', () => {
		expect(buildContactBody({ email: '', tags: '', customFields: {}, identities: {} })).toEqual({});
	});
});

describe('unimsgApiRequest', () => {
	it('joins the base URL without a double slash and sends JSON', async () => {
		const ctx = fakeContext({ handler: () => ({ ok: true }) });
		await unimsgApiRequest.call(
			ctx as never,
			'POST',
			'/messages',
			{ a: 1 },
			{ q: 'x' },
			{ 'X-Test': '1' },
		);
		expect(ctx.requests[0]).toMatchObject({
			method: 'POST',
			url: 'https://unimsg.test/api/public/v1/messages',
			qs: { q: 'x' },
			body: { a: 1 },
			headers: { 'X-Test': '1' },
			json: true,
		});
	});

	it('omits an empty body on GET', async () => {
		const ctx = fakeContext();
		await unimsgApiRequest.call(ctx as never, 'GET', '/workspace');
		expect(ctx.requests[0]).not.toHaveProperty('body');
	});
});

describe('unimsgApiRequestAllItems', () => {
	it('follows next_cursor until it is null', async () => {
		const pages: Record<string, unknown> = {
			undefined: { items: [{ id: 1 }, { id: 2 }], next_cursor: 'c1' },
			c1: { items: [{ id: 3 }], next_cursor: null },
		};
		const ctx = fakeContext({ handler: (r) => pages[String(r.qs?.cursor)] });
		const items = await unimsgApiRequestAllItems.call(ctx as never, '/messages');
		expect(items.map((i) => i.id)).toEqual([1, 2, 3]);
		expect(ctx.requests.map((r) => r.qs?.cursor)).toEqual([undefined, 'c1']);
	});

	it('stops at the limit and asks for no more than it needs', async () => {
		const ctx = fakeContext({
			handler: (r) => ({
				items: Array.from({ length: Number(r.qs?.limit) }, (_, n) => ({ id: n })),
				next_cursor: 'more',
			}),
		});
		const items = await unimsgApiRequestAllItems.call(ctx as never, '/messages', {}, 120);
		expect(items).toHaveLength(120);
		expect(ctx.requests.map((r) => r.qs?.limit)).toEqual([100, 20]);
	});

	it('pages contacts by offset, because their next_cursor is always null', async () => {
		const all = Array.from({ length: 230 }, (_, n) => ({ id: n }));
		const ctx = fakeContext({
			handler: (r) => ({
				items: all.slice(Number(r.qs?.offset), Number(r.qs?.offset) + Number(r.qs?.limit)),
				next_cursor: null,
			}),
		});
		const items = await unimsgApiRequestAllItems.call(
			ctx as never,
			'/contacts',
			{},
			undefined,
			'offset',
		);
		expect(items).toHaveLength(230);
		expect(ctx.requests.map((r) => r.qs?.offset)).toEqual([0, 100, 200]);
	});

	it('does not loop forever on an empty page that still names a cursor', async () => {
		const ctx = fakeContext({ handler: () => ({ items: [], next_cursor: 'again' }) });
		expect(await unimsgApiRequestAllItems.call(ctx as never, '/messages')).toEqual([]);
		expect(ctx.requests).toHaveLength(1);
	});
});
