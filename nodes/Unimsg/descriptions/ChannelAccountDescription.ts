import type { INodeProperties } from 'n8n-workflow';

const show = { resource: ['channelAccount'] };

export const channelAccountOperations: INodeProperties[] = [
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
				description: 'Get a channel account',
				action: 'Get a channel account',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List channel accounts',
				action: 'Get many channel accounts',
			},
			{
				name: 'Get Send Budget',
				value: 'getSendBudget',
				description: 'Get the cold-contact budget of a channel account',
				action: 'Get the send budget of a channel account',
			},
		],
		default: 'getAll',
	},
];

export const channelAccountFields: INodeProperties[] = [
	{
		displayName: 'Channel Account Name or ID',
		name: 'accountId',
		type: 'options',
		required: true,
		default: '',
		typeOptions: { loadOptionsMethod: 'getChannelAccounts' },
		displayOptions: { show: { ...show, operation: ['get', 'getSendBudget'] } },
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
	},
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
];
