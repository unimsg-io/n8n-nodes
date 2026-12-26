import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class UnimsgApi implements ICredentialType {
	name = 'unimsgApi';

	displayName = 'Unimsg API';

	documentationUrl = 'https://github.com/unimsg-io/n8n-nodes#credentials';

	icon = {
		light: 'file:../nodes/Unimsg/unimsg.svg',
		dark: 'file:../nodes/Unimsg/unimsg.dark.svg',
	} as const;

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Workspace API key (umk_live_… or umk_test_…). Create it in Workspace Settings → API Keys and grant only the scopes your workflows need. The connection test lists channel accounts, so it needs channel_accounts:read.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://app.unimsg.io/api/public/v1',
			required: true,
			description:
				'Public API base URL of your Unimsg environment. Change it only if you use a different environment.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// The key needs the `channel_accounts:read` scope for this check; a key without it
	// still works for the operations its scopes allow.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/channel-accounts',
			method: 'GET',
			qs: { limit: 1 },
		},
	};
}
