import type { INodeProperties } from 'n8n-workflow';

const show = { resource: ['message'] };

/** `message_type` values the public API accepts (docs/plans/0059 in the unimsg repo). */
const MEDIA_TYPES = ['image', 'video', 'audio', 'voice', 'document', 'sticker', 'gif'];
const STRUCTURED_TYPES = [
	'location',
	'contact',
	'event',
	'poll',
	'buttons',
	'list',
	'cta_url',
	'cta_copy',
	'cta_call',
	'request_phone',
	'carousel',
];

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
				name: 'Send',
				value: 'send',
				description: 'Send a message to a contact on a channel account',
				action: 'Send a message',
			},
		],
		default: 'send',
	},
];

export const messageFields: INodeProperties[] = [
	// ----- send -----
	{
		displayName: 'Channel Account Name or ID',
		name: 'channelAccountId',
		type: 'options',
		required: true,
		default: '',
		typeOptions: { loadOptionsMethod: 'getChannelAccounts' },
		displayOptions: { show: { ...show, operation: ['send'] } },
		description:
			'The channel account to send from. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Recipient',
		name: 'recipient',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'Contact ID, phone number, email or handle',
		displayOptions: { show: { ...show, operation: ['send'] } },
		description:
			'An existing contact ID, or a raw channel identifier (phone number, email or handle). An identifier Unimsg has not seen yet creates a contact.',
	},
	{
		displayName: 'Message Type',
		name: 'messageType',
		type: 'options',
		default: 'text',
		displayOptions: { show: { ...show, operation: ['send'] } },
		options: [
			{ name: 'Audio', value: 'audio' },
			{ name: 'Buttons', value: 'buttons' },
			{ name: 'Carousel', value: 'carousel' },
			{ name: 'Contact Card', value: 'contact' },
			{ name: 'CTA Call', value: 'cta_call' },
			{ name: 'CTA Copy', value: 'cta_copy' },
			{ name: 'CTA URL', value: 'cta_url' },
			{ name: 'Document', value: 'document' },
			{ name: 'Event', value: 'event' },
			{ name: 'GIF', value: 'gif' },
			{ name: 'Image', value: 'image' },
			{ name: 'List', value: 'list' },
			{ name: 'Location', value: 'location' },
			{ name: 'Poll', value: 'poll' },
			{ name: 'Request Phone', value: 'request_phone' },
			{ name: 'Sticker', value: 'sticker' },
			{ name: 'Text', value: 'text' },
			{ name: 'Video', value: 'video' },
			{ name: 'Voice Note', value: 'voice' },
		],
		description:
			'What to send. A channel can refuse a type it does not support; the API then answers with an error.',
	},
	{
		displayName: 'Text',
		name: 'content',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['send'], messageType: ['text'] } },
		description: 'The message text (up to 65,536 characters)',
	},
	{
		displayName: 'Media URL',
		name: 'mediaUrl',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://example.com/file.jpg',
		displayOptions: { show: { ...show, operation: ['send'], messageType: MEDIA_TYPES } },
		description:
			'Public http(s) URL the channel adapter fetches the file from. It is subject to the outbound media host allowlist.',
	},
	{
		displayName: 'Metadata (JSON)',
		name: 'metadata',
		type: 'json',
		required: true,
		default: '{}',
		displayOptions: { show: { ...show, operation: ['send'], messageType: STRUCTURED_TYPES } },
		description:
			'Structured body of the message, validated against the channel’s message-type schema before sending. Must be a non-empty JSON object.',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { ...show, operation: ['send'] } },
		options: [
			{
				displayName: 'Caption',
				name: 'caption',
				type: 'string',
				default: '',
				displayOptions: { show: { '/messageType': ['image', 'video', 'document', 'gif'] } },
				description: 'Caption shown with the media',
			},
			{
				displayName: 'Deadline (Seconds)',
				name: 'deadlineSeconds',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 604800 },
				default: 60,
				description:
					'How long the message may wait for the channel’s cold-contact budget before it fails as expired',
			},
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Sending the same key twice sends once. Leave empty to use the execution ID, node and item number, so a retried step does not send twice.',
			},
			{
				displayName: 'On Cold-Contact Limit',
				name: 'onLimit',
				type: 'options',
				default: 'queue',
				options: [
					{ name: 'Queue Until Budget Frees', value: 'queue' },
					{ name: 'Fail Immediately', value: 'reject' },
				],
				description: 'What to do when the channel account has reached its cold-contact budget',
			},
			{
				displayName: 'Reply To Message ID',
				name: 'replyToMessageId',
				type: 'string',
				default: '',
				description: 'ID of a message to reply to',
			},
		],
	},

	// ----- get -----
	{
		displayName: 'Message ID',
		name: 'messageId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['get'] } },
		description: 'The ID of the message',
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
			{
				displayName: 'Channel Account Name or ID',
				name: 'channelAccountId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getChannelAccounts' },
				default: '',
				description:
					'Only messages on this channel account. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Contact ID',
				name: 'contactId',
				type: 'string',
				default: '',
				description: 'Only messages with this contact',
			},
			{
				displayName: 'Direction',
				name: 'direction',
				type: 'options',
				default: 'inbound',
				options: [
					{ name: 'Inbound', value: 'inbound' },
					{ name: 'Outbound', value: 'outbound' },
				],
			},
		],
	},
];
