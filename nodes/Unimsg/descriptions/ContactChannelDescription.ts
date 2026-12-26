import type { INodeProperties } from 'n8n-workflow';

const show = { resource: ['contactIdentity'] };

export const contactChannelOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show },
		options: [
			{
				name: 'Add',
				value: 'add',
				description: 'Add a phone number, email or username to a contact',
				action: 'Add a channel address to a contact',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List the channel addresses of a contact',
				action: 'Get many channel addresses of a contact',
			},
			{
				name: 'Opt In',
				value: 'optIn',
				description: 'Allow messages to this address again',
				action: 'Opt a channel address in',
			},
			{
				name: 'Opt Out',
				value: 'optOut',
				description: 'Stop messages to this address (an unsubscribe)',
				action: 'Opt a channel address out',
			},
		],
		default: 'getAll',
	},
];

export const contactChannelFields: INodeProperties[] = [
	{
		displayName: 'Contact',
		name: 'contactId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'Contact ID, email or phone number',
		displayOptions: { show },
		description: 'Use the contact ID, or just the email address or phone number',
	},
	{
		displayName: 'Channel Address',
		name: 'identity',
		type: 'string',
		required: true,
		default: '',
		placeholder: '+989121234567',
		displayOptions: { show: { ...show, operation: ['optIn', 'optOut'] } },
		description: 'The phone number, email or @username to change, or its ID',
	},
	{
		displayName: 'Channel Name or ID',
		name: 'channelType',
		type: 'options',
		required: true,
		typeOptions: { loadOptionsMethod: 'getChannelTypes' },
		default: '',
		displayOptions: { show: { ...show, operation: ['add'] } },
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
	},
	{
		displayName: 'Address',
		name: 'identifierValue',
		type: 'string',
		required: true,
		default: '',
		placeholder: '+989121234567',
		displayOptions: { show: { ...show, operation: ['add'] } },
		description:
			'Phone number, email or @username on that channel. Phone numbers are cleaned up for you.',
	},
];
