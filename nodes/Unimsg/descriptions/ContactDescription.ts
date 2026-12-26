import type { INodeProperties } from 'n8n-workflow';

const show = { resource: ['contact'] };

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
				description: 'Get a contact by ID',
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
				description: 'Update a contact',
				action: 'Update a contact',
			},
		],
		default: 'create',
	},
];

/** Contact fields that are the same on create, update and upsert. */
const profileFields = (): INodeProperties[] => [
	{
		displayName: 'Avatar URL',
		name: 'avatarUrl',
		type: 'string',
		default: '',
	},
	{
		displayName: 'Company',
		name: 'companyName',
		type: 'string',
		default: '',
	},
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
		description: 'Custom field values to set on the contact',
	},
	{
		displayName: 'Display Name',
		name: 'displayName',
		type: 'string',
		default: '',
	},
	{
		displayName: 'First Name',
		name: 'firstName',
		type: 'string',
		default: '',
	},
	{
		displayName: 'Job Title',
		name: 'jobTitle',
		type: 'string',
		default: '',
	},
	{
		displayName: 'Last Name',
		name: 'lastName',
		type: 'string',
		default: '',
	},
	{
		displayName: 'Tags',
		name: 'tags',
		type: 'string',
		default: '',
		placeholder: 'vip, newsletter',
		description:
			'Comma-separated tags. On Update and Create or Update this replaces the contact’s tags; use Add Tags to keep the existing ones.',
	},
];

export const contactFields: INodeProperties[] = [
	// ----- create -----
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'name@email.com',
		default: '',
		displayOptions: { show: { ...show, operation: ['create'] } },
		description: 'Email address. Provide at least an email, a phone number or a channel identity.',
	},
	{
		displayName: 'Phone',
		name: 'phone',
		type: 'string',
		default: '',
		placeholder: '+989121234567',
		displayOptions: { show: { ...show, operation: ['create'] } },
		description: 'Phone number in international format',
	},
	{
		displayName: 'Channel Identities',
		name: 'identities',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Identity',
		default: {},
		displayOptions: { show: { ...show, operation: ['create'] } },
		options: [
			{
				displayName: 'Identity',
				name: 'identity',
				values: [
					{
						displayName: 'Channel Type',
						name: 'channelType',
						type: 'string',
						default: '',
						placeholder: 'baileys',
						description: 'Channel slug, for example baileys, telego or livechat',
					},
					{
						displayName: 'Identifier',
						name: 'identifierValue',
						type: 'string',
						default: '',
						description: 'Phone number, email or handle on that channel',
					},
				],
			},
		],
		description: 'Channel addresses to attach to the new contact',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { ...show, operation: ['create'] } },
		options: profileFields(),
	},

	// ----- upsert -----
	{
		displayName: 'Match By',
		name: 'matchBy',
		type: 'options',
		default: 'email',
		displayOptions: { show: { ...show, operation: ['upsert'] } },
		options: [
			{ name: 'Email', value: 'email' },
			{ name: 'Phone', value: 'phone' },
		],
		description: 'Which field decides whether the contact already exists',
	},
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		placeholder: 'name@email.com',
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['upsert'], matchBy: ['email'] } },
	},
	{
		displayName: 'Phone',
		name: 'phone',
		type: 'string',
		placeholder: '+989121234567',
		required: true,
		default: '',
		displayOptions: { show: { ...show, operation: ['upsert'], matchBy: ['phone'] } },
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

	// ----- get / update / delete / tags -----
	{
		displayName: 'Contact ID',
		name: 'contactId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: {
			show: { ...show, operation: ['get', 'update', 'delete', 'addTags', 'removeTags'] },
		},
		description: 'The ID of the contact',
	},
	{
		displayName: 'Tags',
		name: 'tagList',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'vip, newsletter',
		displayOptions: { show: { ...show, operation: ['addTags', 'removeTags'] } },
		description: 'Comma-separated tags',
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { ...show, operation: ['update'] } },
		options: [
			...profileFields(),
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'name@email.com',
				default: '',
			},
			{
				displayName: 'Phone',
				name: 'phone',
				type: 'string',
				default: '',
			},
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
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { ...show, operation: ['getAll'] } },
		options: [
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Free-text search over contact details',
			},
		],
	},
];
