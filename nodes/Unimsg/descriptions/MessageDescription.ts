import type { INodeProperties } from 'n8n-workflow';

import { CAPTION_TYPES, MEDIA_TYPES } from '../MessageBody';

const show = { resource: ['message'] };
const send = { ...show, operation: ['send'] };

const channelAccountOption = (description: string): INodeProperties => ({
	displayName: 'Channel Account Name or ID',
	name: 'channelAccountId',
	type: 'options',
	typeOptions: { loadOptionsMethod: 'getChannelAccounts' },
	default: '',
	description: `${description} Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>`,
});

export const messageOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get a message by ID',
				action: 'Get a message',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List messages across your channels',
				action: 'Get many messages',
			},
			{
				name: 'Reply',
				value: 'reply',
				description: 'Reply to a message on the same channel, with just its ID and your text',
				action: 'Reply to a message',
			},
			{
				name: 'Send',
				value: 'send',
				description: 'Send a message to a contact',
				action: 'Send a message',
			},
		],
		default: 'send',
	},
];

export const messageFields: INodeProperties[] = [
	// ----- send: who and what -----
	{
		...channelAccountOption('The channel account to send from.'),
		required: true,
		displayOptions: { show: send },
	},
	{
		displayName: 'To',
		name: 'recipient',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'Phone number, email, @username or contact ID',
		displayOptions: { show: send },
		description:
			'Who gets the message. A new phone number, email or handle creates a contact for you.',
	},
	{
		displayName: 'Message Type',
		name: 'messageType',
		type: 'options',
		default: 'text',
		displayOptions: { show: send },
		options: [
			{ name: 'Audio', value: 'audio' },
			{ name: 'Buttons', value: 'buttons', description: 'Text with up to 3 reply buttons' },
			{ name: 'Document', value: 'document' },
			{ name: 'GIF', value: 'gif' },
			{ name: 'Image', value: 'image' },
			{
				name: 'Link Button',
				value: 'cta_url',
				description: 'Text with one button that opens a link',
			},
			{ name: 'List', value: 'list', description: 'Text with a menu of choices' },
			{ name: 'Location', value: 'location' },
			{
				name: 'Other (JSON)',
				value: 'other',
				description: 'Event, contact card, carousel and more',
			},
			{ name: 'Poll', value: 'poll' },
			{ name: 'Sticker', value: 'sticker' },
			{ name: 'Text', value: 'text' },
			{ name: 'Video', value: 'video' },
			{ name: 'Voice Note', value: 'voice' },
		],
		description: 'A channel can refuse a type it does not support, and says so in the error',
	},

	// ----- send: the form of each type -----
	{
		displayName: 'Text',
		name: 'content',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		displayOptions: { show: { ...send, messageType: ['text'] } },
	},
	{
		displayName: 'File URL',
		name: 'mediaUrl',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://example.com/file.jpg',
		displayOptions: { show: { ...send, messageType: MEDIA_TYPES } },
		description: 'Public link to the file. The channel downloads it from there.',
	},
	{
		displayName: 'Caption',
		name: 'caption',
		type: 'string',
		default: '',
		displayOptions: { show: { ...send, messageType: CAPTION_TYPES } },
		description: 'Optional text shown with the file',
	},
	{
		displayName: 'Latitude',
		name: 'latitude',
		type: 'number',
		required: true,
		default: 0,
		typeOptions: { numberPrecision: 6 },
		displayOptions: { show: { ...send, messageType: ['location'] } },
	},
	{
		displayName: 'Longitude',
		name: 'longitude',
		type: 'number',
		required: true,
		default: 0,
		typeOptions: { numberPrecision: 6 },
		displayOptions: { show: { ...send, messageType: ['location'] } },
	},
	{
		displayName: 'Place Name',
		name: 'locationName',
		type: 'string',
		default: '',
		displayOptions: { show: { ...send, messageType: ['location'] } },
	},
	{
		displayName: 'Address',
		name: 'address',
		type: 'string',
		default: '',
		displayOptions: { show: { ...send, messageType: ['location'] } },
	},
	{
		displayName: 'Question',
		name: 'question',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { ...send, messageType: ['poll'] } },
	},
	{
		displayName: 'Answers',
		name: 'pollOptions',
		type: 'string',
		typeOptions: { multipleValues: true, multipleValueButtonText: 'Add Answer' },
		required: true,
		default: [],
		displayOptions: { show: { ...send, messageType: ['poll'] } },
		description: 'Two to twelve answers',
	},
	{
		displayName: 'Allow Several Answers',
		name: 'allowMultiple',
		type: 'boolean',
		default: false,
		displayOptions: { show: { ...send, messageType: ['poll'] } },
	},
	{
		displayName: 'Message Text',
		name: 'bodyText',
		type: 'string',
		typeOptions: { rows: 3 },
		required: true,
		default: '',
		displayOptions: { show: { ...send, messageType: ['buttons', 'cta_url', 'list'] } },
	},
	{
		displayName: 'Buttons',
		name: 'buttons',
		type: 'string',
		typeOptions: { multipleValues: true, multipleValueButtonText: 'Add Button' },
		required: true,
		default: [],
		displayOptions: { show: { ...send, messageType: ['buttons'] } },
		description:
			'One to three buttons. When the contact taps one, the reply contains the button text.',
	},
	{
		displayName: 'Button Text',
		name: 'buttonText',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { ...send, messageType: ['cta_url', 'list'] } },
		description: 'The label on the button',
	},
	{
		displayName: 'Link',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://example.com',
		displayOptions: { show: { ...send, messageType: ['cta_url'] } },
	},
	{
		displayName: 'Items',
		name: 'listItems',
		type: 'string',
		typeOptions: { multipleValues: true, multipleValueButtonText: 'Add Item' },
		required: true,
		default: [],
		displayOptions: { show: { ...send, messageType: ['list'] } },
		description:
			'The choices in the menu (up to 10). The reply contains the item the contact picked.',
	},
	{
		displayName: 'Type',
		name: 'otherType',
		type: 'options',
		default: 'carousel',
		displayOptions: { show: { ...send, messageType: ['other'] } },
		options: [
			{ name: 'Call Button', value: 'cta_call' },
			{ name: 'Carousel', value: 'carousel' },
			{ name: 'Contact Card', value: 'contact' },
			{ name: 'Copy-Code Button', value: 'cta_copy' },
			{ name: 'Event', value: 'event' },
			{ name: 'Request Phone Number', value: 'request_phone' },
		],
	},
	{
		displayName: 'Content (JSON)',
		name: 'metadata',
		type: 'json',
		required: true,
		default: '{}',
		displayOptions: { show: { ...send, messageType: ['other'] } },
		description:
			'The message body as a JSON object. Unimsg checks it against the channel before sending and tells you what is wrong.',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: send },
		options: [
			{
				displayName: 'If the Send Limit Is Reached',
				name: 'onLimit',
				type: 'options',
				default: 'queue',
				options: [
					{ name: 'Fail Right Away', value: 'reject' },
					{ name: 'Wait and Send Later', value: 'queue' },
				],
				description:
					'What to do when the channel account has used up its daily limit for new contacts',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Sending the same key twice sends once. Leave empty to protect retries of this step automatically.',
			},
			{
				displayName: 'Reply To Message ID',
				name: 'replyToMessageId',
				type: 'string',
				default: '',
				description: 'Show this message as a reply to another one',
			},
			{
				displayName: 'Wait at Most (Seconds)',
				name: 'deadlineSeconds',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 604800 },
				default: 60,
				description: 'How long a waiting message may wait before it fails as expired',
			},
		],
	},

	// ----- reply -----
	{
		displayName: 'Message ID',
		name: 'messageId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'ID of the message to answer',
		displayOptions: { show: { ...show, operation: ['reply'] } },
		description:
			'The message you are replying to. After a Unimsg Trigger this is the ID of the incoming message. The reply goes to the same contact on the same channel account.',
	},
	{
		displayName: 'Text',
		name: 'content',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['reply'] } },
	},

	// ----- get -----
	{
		displayName: 'Message ID',
		name: 'messageId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['get'] } },
	},

	// ----- getAll -----
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: { show: { ...show, operation: ['getAll'] } },
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		displayOptions: { show: { ...show, operation: ['getAll'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { ...show, operation: ['getAll'] } },
		options: [
			channelAccountOption('Only messages on this channel account.'),
			{
				displayName: 'Contact',
				name: 'contactId',
				type: 'string',
				default: '',
				placeholder: 'Contact ID, email or phone number',
				description: 'Only messages with this contact',
			},
			{
				displayName: 'Direction',
				name: 'direction',
				type: 'options',
				default: 'inbound',
				options: [
					{ name: 'Received', value: 'inbound' },
					{ name: 'Sent', value: 'outbound' },
				],
			},
		],
	},
];
