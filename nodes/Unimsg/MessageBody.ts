import type { IDataObject } from 'n8n-workflow';

/** The message types the node offers as a plain form. Everything else goes through "Other (JSON)". */
export const MEDIA_TYPES = ['image', 'video', 'audio', 'voice', 'document', 'sticker', 'gif'];

/** Media types that can carry a caption. */
export const CAPTION_TYPES = ['image', 'video', 'document', 'gif'];

/** Types the API accepts only with a structured `metadata` object, offered through "Other (JSON)". */
export const JSON_ONLY_TYPES = [
	'contact',
	'event',
	'cta_copy',
	'cta_call',
	'request_phone',
	'carousel',
];

/** Raised when the form is incomplete; the node turns it into a NodeOperationError. */
export type Fail = (message: string) => never;

export interface MessagePayload extends IDataObject {
	message_type: string;
	content?: string;
	media_url?: string;
	caption?: string;
	metadata?: IDataObject;
}

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

/** A list of non-empty, trimmed strings; accepts what n8n's "multiple values" field gives. */
export function cleanList(value: unknown): string[] {
	const raw = Array.isArray(value) ? value : [];
	return raw.map((entry) => text(entry)).filter((entry) => entry !== '');
}

function requireText(value: unknown, label: string, fail: Fail): string {
	const result = text(value);
	if (result === '') fail(`${label} is required`);
	return result;
}

function requireItems(
	value: unknown,
	label: string,
	min: number,
	max: number,
	fail: Fail,
): string[] {
	const items = cleanList(value);
	if (items.length < min) {
		fail(min === 1 ? `Add at least one ${label}` : `Add at least ${min} ${label}s`);
	}
	if (items.length > max) fail(`Use at most ${max} ${label}s`);
	if (new Set(items).size !== items.length) fail(`${label}s must all be different`);
	return items;
}

/** Parses the "Other (JSON)" metadata: a non-empty JSON object, given as text or as an object. */
export function parseMetadata(raw: unknown, fail: Fail): IDataObject {
	let value = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch {
			return fail('Content (JSON) is not valid JSON');
		}
	}
	if (
		typeof value !== 'object' ||
		value === null ||
		Array.isArray(value) ||
		Object.keys(value).length === 0
	) {
		return fail('Content (JSON) must be a JSON object with something in it');
	}
	return value as IDataObject;
}

/**
 * Turns the Send form into the API body. `kind` is the Message Type chosen in the node; `p`
 * holds the form values. Only the fields of that kind are read, so a leftover value from
 * another type never leaks into the message.
 */
export function buildMessagePayload(kind: string, p: IDataObject, fail: Fail): MessagePayload {
	if (kind === 'text') {
		return { message_type: 'text', content: requireText(p.content, 'Text', fail) };
	}

	if (MEDIA_TYPES.includes(kind)) {
		const payload: MessagePayload = {
			message_type: kind,
			media_url: requireText(p.mediaUrl, 'File URL', fail),
		};
		const caption = text(p.caption);
		if (caption !== '' && CAPTION_TYPES.includes(kind)) payload.caption = caption;
		return payload;
	}

	switch (kind) {
		case 'location': {
			const latitude = Number(p.latitude);
			const longitude = Number(p.longitude);
			if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) {
				fail('Latitude must be a number between -90 and 90');
			}
			if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) {
				fail('Longitude must be a number between -180 and 180');
			}
			const metadata: IDataObject = { latitude, longitude };
			if (text(p.locationName) !== '') metadata.name = text(p.locationName);
			if (text(p.address) !== '') metadata.address = text(p.address);
			return { message_type: 'location', metadata };
		}
		case 'poll': {
			const options = requireItems(p.pollOptions, 'answer', 2, 12, fail);
			return {
				message_type: 'poll',
				metadata: {
					question: requireText(p.question, 'Question', fail),
					options,
					selectable_count: p.allowMultiple === true ? options.length : 1,
				},
			};
		}
		case 'buttons': {
			const titles = requireItems(p.buttons, 'button', 1, 3, fail);
			return {
				message_type: 'buttons',
				metadata: {
					body: { text: requireText(p.bodyText, 'Message text', fail) },
					// The button text doubles as its id, so a reply carries the text the person picked.
					buttons: titles.map((title) => ({ id: title, title })),
				},
			};
		}
		case 'cta_url':
			return {
				message_type: 'cta_url',
				metadata: {
					body: { text: requireText(p.bodyText, 'Message text', fail) },
					url: requireText(p.url, 'Link', fail),
					button_text: requireText(p.buttonText, 'Button text', fail),
				},
			};
		case 'list': {
			const items = requireItems(p.listItems, 'item', 1, 10, fail);
			return {
				message_type: 'list',
				metadata: {
					body: { text: requireText(p.bodyText, 'Message text', fail) },
					button_text: requireText(p.buttonText, 'Button text', fail),
					sections: [{ title: 'Options', rows: items.map((title) => ({ id: title, title })) }],
				},
			};
		}
		case 'other': {
			const type = text(p.otherType);
			if (!JSON_ONLY_TYPES.includes(type)) fail('Choose the Type to send under Other (JSON)');
			return { message_type: type, metadata: parseMetadata(p.metadata, fail) };
		}
		default:
			return fail(`Unknown message type: ${kind}`);
	}
}
