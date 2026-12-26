import { createHmac, timingSafeEqual } from 'crypto';

export const SVIX_TOLERANCE_SECONDS = 5 * 60;

export interface SvixHeaders {
	id?: string;
	timestamp?: string;
	signature?: string;
}

/**
 * Verifies a Svix webhook delivery (docs/guides/webhooks.md in the unimsg repo).
 *
 * The signed string is `<svix-id>.<svix-timestamp>.<raw body>`, HMAC-SHA256 with the
 * base64-decoded `whsec_` secret. The header can carry several space-separated `v1,<sig>`
 * values (two while a secret is being rotated); any one matching is enough.
 * The body must be the exact bytes received, not re-serialised JSON.
 */
export function verifySvixSignature(
	secret: string,
	headers: SvixHeaders,
	rawBody: Buffer | string,
	nowSeconds: number = Math.floor(Date.now() / 1000),
	toleranceSeconds: number = SVIX_TOLERANCE_SECONDS,
): boolean {
	const { id, timestamp, signature } = headers;
	if (!secret || !id || !timestamp || !signature) return false;

	const sentAt = Number(timestamp);
	if (!Number.isFinite(sentAt) || Math.abs(nowSeconds - sentAt) > toleranceSeconds) return false;

	const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
	const body = typeof rawBody === 'string' ? Buffer.from(rawBody) : rawBody;
	const expected = createHmac('sha256', key)
		.update(Buffer.concat([Buffer.from(`${id}.${timestamp}.`), body]))
		.digest();

	for (const part of signature.split(' ')) {
		const [version, value] = part.split(',');
		if (version !== 'v1' || !value) continue;
		const candidate = Buffer.from(value, 'base64');
		if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) return true;
	}
	return false;
}
