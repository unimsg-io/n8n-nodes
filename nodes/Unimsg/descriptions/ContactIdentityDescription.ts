import type { INodeProperties } from 'n8n-workflow';

const show = { resource: ['contactIdentity'] };

export const contactIdentityOperations: INodeProperties[] = [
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
				description: 'Add a channel address to a contact',
				action: 'Add a channel identity',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List a contact’s channel addresses',
				action: 'Get many channel identities',
			},
			{
				name: 'Opt In',
				value: 'optIn',
				description: 'Restore consent for a channel address',
				action: 'Opt a channel identity in',
			},
			{
				name: 'Opt Out',
				value: 'optOut',
				description: 'Record an unsubscribe for a channel address',
				action: 'Opt a channel identity out',
			},
		],
		default: 'getAll',
	},
];

export const contactIdentityFields: INodeProperties[] = [
	{
		displayName: 'Contact ID',
		name: 'contactId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show },
		description: 'The ID of the contact the address belongs to',
	},
	{
		displayName: 'Identity ID',
		name: 'identityId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['optIn', 'optOut'] } },
		description: 'The ID of the channel address (see Get Many)',
	},
	{
		displayName: 'Channel Type',
		name: 'channelType',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'baileys',
		displayOptions: { show: { ...show, operation: ['add'] } },
		description: 'Channel slug, for example baileys, telego or livechat',
	},
	{
		displayName: 'Identifier',
		name: 'identifierValue',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['add'] } },
		description:
			'Phone number, email or handle on that channel. Phone numbers are normalised to E.164.',
	},
	{
		displayName: 'Identifier Type',
		name: 'identifierType',
		type: 'options',
		default: '',
		displayOptions: { show: { ...show, operation: ['add'] } },
		options: [
			{ name: 'Derive From Channel', value: '' },
			{ name: 'Email', value: 'email' },
			{ name: 'Phone', value: 'phone' },
			{ name: 'Username', value: 'username' },
		],
	},
];
