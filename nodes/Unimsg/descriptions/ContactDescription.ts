import type { INodeProperties } from 'n8n-workflow';

const show = { resource: ['contact'] };
const needsContact = ['get', 'update', 'delete', 'addTags', 'removeTags'];

export const contactOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show },
		options: [
			{
				name: 'Add Tags',
				value: 'addTags',
				description: 'Add tags to a contact, keeping the ones it already has',
				action: 'Add tags to a contact',
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Create a contact',
				action: 'Create a contact',
			},
			{
				name: 'Create or Update',
				value: 'upsert',
				description: 'Create a new record, or update the current one if it already exists (upsert)',
				action: 'Create or update a contact',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a contact',
				action: 'Delete a contact',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a contact by ID, email or phone number',
				action: 'Get a contact',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List or search contacts',
				action: 'Get many contacts',
			},
			{
				name: 'Remove Tags',
				value: 'removeTags',
				description: 'Remove tags from a contact',
				action: 'Remove tags from a contact',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Change the details of a contact',
				action: 'Update a contact',
			},
		],
		default: 'create',
	},
];

/** The fields every create, update and upsert form shares, in the order people reach for them. */
const profileFields = (): INodeProperties[] => [
	{ displayName: 'Company', name: 'companyName', type: 'string', default: '' },
	{
		displayName: 'Custom Fields',
		name: 'customFields',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Custom Field',
		default: {},
		options: [
			{
				displayName: 'Field',
				name: 'field',
				values: [
					{ displayName: 'Name', name: 'name', type: 'string', default: '' },
					{ displayName: 'Value', name: 'value', type: 'string', default: '' },
				],
			},
		],
		description: 'Extra details to keep on the contact',
	},
	{ displayName: 'Display Name', name: 'displayName', type: 'string', default: '' },
	{ displayName: 'Job Title', name: 'jobTitle', type: 'string', default: '' },
	{
		displayName: 'Tags',
		name: 'tags',
		type: 'string',
		default: '',
		placeholder: 'vip, newsletter',
		description:
			'Comma-separated. This replaces the contact’s tags; use Add Tags to keep the existing ones.',
	},
];

const nameFields = (operation: string[]): INodeProperties[] => [
	{
		displayName: 'First Name',
		name: 'firstName',
		type: 'string',
		default: '',
		displayOptions: { show: { ...show, operation } },
	},
	{
		displayName: 'Last Name',
		name: 'lastName',
		type: 'string',
		default: '',
		displayOptions: { show: { ...show, operation } },
	},
];

export const contactFields: INodeProperties[] = [
	// ----- the contact to work on (one field for every operation) -----
	{
		displayName: 'Contact',
		name: 'contactId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'Contact ID, email or phone number',
		displayOptions: { show: { ...show, operation: needsContact } },
		description:
			'Use the contact ID, or just the email address or phone number. An email or phone is looked up for you.',
	},

	// ----- create -----
	...nameFields(['create']),
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'name@email.com',
		default: '',
		displayOptions: { show: { ...show, operation: ['create'] } },
		description: 'Give an email, a phone number, or a channel address under Additional Fields',
	},
	{
		displayName: 'Phone',
		name: 'phone',
		type: 'string',
		default: '',
		placeholder: '+989121234567',
		displayOptions: { show: { ...show, operation: ['create'] } },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { ...show, operation: ['create'] } },
		options: [
			{
				displayName: 'Channel Addresses',
				name: 'identities',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Address',
				default: {},
				options: [
					{
						displayName: 'Address',
						name: 'identity',
						values: [
							{
								displayName: 'Channel Name or ID',
								name: 'channelType',
								type: 'options',
								typeOptions: { loadOptionsMethod: 'getChannelTypes' },
								default: '',
								description:
									'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
							},
							{
								displayName: 'Address',
								name: 'identifierValue',
								type: 'string',
								default: '',
								description: 'Phone number, email or @username on that channel',
							},
						],
					},
				],
			},
			...profileFields(),
		],
	},

	// ----- upsert -----
	...nameFields(['upsert']),
	{
		displayName: 'Email or Phone',
		name: 'emailOrPhone',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'name@email.com or +989121234567',
		displayOptions: { show: { ...show, operation: ['upsert'] } },
		description:
			'Updates the contact with this email or phone number, or creates one if there is none',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { ...show, operation: ['upsert'] } },
		options: profileFields(),
	},

	// ----- tags -----
	{
		displayName: 'Tags',
		name: 'tagList',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'vip, newsletter',
		displayOptions: { show: { ...show, operation: ['addTags', 'removeTags'] } },
		description: 'Comma-separated',
	},

	// ----- update -----
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { ...show, operation: ['update'] } },
		options: [
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'name@email.com',
				default: '',
			},
			{ displayName: 'First Name', name: 'firstName', type: 'string', default: '' },
			{ displayName: 'Last Name', name: 'lastName', type: 'string', default: '' },
			{ displayName: 'Phone', name: 'phone', type: 'string', default: '' },
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'active',
				options: [
					{ name: 'Active', value: 'active' },
					{ name: 'Archived', value: 'archived' },
					{ name: 'Blocked', value: 'blocked' },
					{ name: 'Inactive', value: 'inactive' },
				],
			},
			...profileFields(),
		],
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
		displayName: 'Search',
		name: 'search',
		type: 'string',
		default: '',
		placeholder: 'Name, email or phone number',
		displayOptions: { show: { ...show, operation: ['getAll'] } },
		description: 'Only contacts that match this text. Leave empty to list everyone.',
	},
];
