import { describe, expect, it } from 'vitest';

import { buildMessagePayload } from '../nodes/Unimsg/MessageBody';

const fail = (message: string): never => {
	throw new Error(message);
};
const build = (kind: string, form: Record<string, unknown>) =>
	buildMessagePayload(kind, form as never, fail);

describe('buildMessagePayload', () => {
	it('text', () => {
		expect(build('text', { content: ' hi ' })).toEqual({ message_type: 'text', content: 'hi' });
	});

	it('media keeps a caption only where the type can carry one', () => {
		expect(build('image', { mediaUrl: 'https://x/a.jpg', caption: 'c' })).toEqual({
			message_type: 'image',
			media_url: 'https://x/a.jpg',
			caption: 'c',
		});
		expect(build('voice', { mediaUrl: 'https://x/a.ogg', caption: 'c' })).not.toHaveProperty(
			'caption',
		);
	});

	it('buttons and list use their text as the id, so a reply carries what was picked', () => {
		expect(build('buttons', { bodyText: 'Pick', buttons: ['Yes', 'No'] })).toEqual({
			message_type: 'buttons',
			metadata: {
				body: { text: 'Pick' },
				buttons: [
					{ id: 'Yes', title: 'Yes' },
					{ id: 'No', title: 'No' },
				],
			},
		});
		const list = build('list', { bodyText: 'Menu', buttonText: 'Open', listItems: ['A', 'B'] });
		expect(list.metadata).toMatchObject({
			button_text: 'Open',
			sections: [
				{
					rows: [
						{ id: 'A', title: 'A' },
						{ id: 'B', title: 'B' },
					],
				},
			],
		});
	});

	it('poll allows several answers when asked', () => {
		const poll = build('poll', {
			question: 'Tea?',
			pollOptions: ['Yes', 'No'],
			allowMultiple: true,
		});
		expect(poll.metadata).toMatchObject({ selectable_count: 2 });
	});

	it('other (JSON) accepts text or an object', () => {
		expect(build('other', { otherType: 'event', metadata: '{"title":"x"}' }).metadata).toEqual({
			title: 'x',
		});
		expect(build('other', { otherType: 'event', metadata: { title: 'x' } }).message_type).toBe(
			'event',
		);
	});

	it.each([
		['text', {}, 'Text is required'],
		['image', {}, 'File URL is required'],
		['location', { latitude: 95, longitude: 0 }, 'Latitude must be'],
		['location', { latitude: 0, longitude: 200 }, 'Longitude must be'],
		['poll', { question: '', pollOptions: ['a', 'b'] }, 'Question is required'],
		['poll', { question: 'q', pollOptions: ['a', 'a'] }, 'must all be different'],
		['buttons', { bodyText: 'x', buttons: ['1', '2', '3', '4'] }, 'at most 3'],
		['cta_url', { bodyText: 'x', buttonText: 'Go' }, 'Link is required'],
		['list', { bodyText: 'x', buttonText: 'Open', listItems: [] }, 'at least one item'],
		['other', { otherType: 'text', metadata: '{}' }, 'Choose the Type'],
		['other', { otherType: 'event', metadata: 'nope' }, 'Content (JSON) is not valid JSON'],
		['other', { otherType: 'event', metadata: '{}' }, 'with something in it'],
		['mystery', {}, 'Unknown message type'],
	])('%s %j says "%s"', (kind, form, message) => {
		expect(() => build(kind, form)).toThrow(message);
	});
});
