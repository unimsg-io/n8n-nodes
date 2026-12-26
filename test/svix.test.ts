import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';

import { verifySvixSignature } from '../nodes/UnimsgTrigger/svix';

const secretBytes = Buffer.from('0123456789abcdef0123456789abcdef');
const secret = `whsec_${secretBytes.toString('base64')}`;
const now = 1_800_000_000;

function sign(id: string, timestamp: number, body: string, key = secretBytes): string {
	const digest = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
	return `v1,${digest}`;
}

describe('verifySvixSignature', () => {
	const body = '{"id":"msg-1"}';
	const headers = (signature: string, timestamp = now) => ({
		id: 'msg_1',
		timestamp: String(timestamp),
		signature,
	});

	it('accepts a correctly signed delivery', () => {
		expect(verifySvixSignature(secret, headers(sign('msg_1', now, body)), body, now)).toBe(true);
	});

	it('accepts a Buffer body', () => {
		expect(
			verifySvixSignature(secret, headers(sign('msg_1', now, body)), Buffer.from(body), now),
		).toBe(true);
	});

	it('accepts when any of several signatures matches (secret rotation)', () => {
		const stale = sign('msg_1', now, body, Buffer.from('an old secret an old secret....'));
		const header = `${stale} ${sign('msg_1', now, body)}`;
		expect(verifySvixSignature(secret, headers(header), body, now)).toBe(true);
	});

	it('rejects a changed body', () => {
		expect(
			verifySvixSignature(secret, headers(sign('msg_1', now, body)), '{"id":"msg-2"}', now),
		).toBe(false);
	});

	it('rejects a signature from another secret', () => {
		const other = sign('msg_1', now, body, Buffer.from('another secret another secret..'));
		expect(verifySvixSignature(secret, headers(other), body, now)).toBe(false);
	});

	it('rejects a timestamp outside the five minute window, in both directions', () => {
		const old = now - 301;
		expect(verifySvixSignature(secret, headers(sign('msg_1', old, body), old), body, now)).toBe(
			false,
		);
		const future = now + 301;
		expect(
			verifySvixSignature(secret, headers(sign('msg_1', future, body), future), body, now),
		).toBe(false);
		const edge = now - 300;
		expect(verifySvixSignature(secret, headers(sign('msg_1', edge, body), edge), body, now)).toBe(
			true,
		);
	});

	it('rejects missing headers and an empty secret', () => {
		const good = sign('msg_1', now, body);
		expect(
			verifySvixSignature(secret, { timestamp: String(now), signature: good }, body, now),
		).toBe(false);
		expect(verifySvixSignature(secret, { id: 'msg_1', signature: good }, body, now)).toBe(false);
		expect(verifySvixSignature(secret, { id: 'msg_1', timestamp: String(now) }, body, now)).toBe(
			false,
		);
		expect(verifySvixSignature('', headers(good), body, now)).toBe(false);
	});

	it('ignores signature versions other than v1 and malformed parts', () => {
		const digest = sign('msg_1', now, body).slice(3);
		expect(verifySvixSignature(secret, headers(`v2,${digest}`), body, now)).toBe(false);
		expect(verifySvixSignature(secret, headers('v1,'), body, now)).toBe(false);
		expect(verifySvixSignature(secret, headers('garbage'), body, now)).toBe(false);
	});
});
