import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { vi } from 'vitest';

export type Handler = (request: IHttpRequestOptions) => unknown;

export interface FakeContextOptions {
	/** Node parameters by name (the same value for every item). */
	params?: Record<string, unknown>;
	/** Answers every HTTP request the node makes. */
	handler?: Handler;
	items?: IDataObject[];
	staticData?: IDataObject;
	continueOnFail?: boolean;
}

/**
 * A just-enough stand-in for n8n's execute/hook/webhook function contexts, so node logic
 * runs against a scripted API without a running n8n.
 */
export function fakeContext(options: FakeContextOptions = {}) {
	const requests: IHttpRequestOptions[] = [];
	const staticData = options.staticData ?? {};
	const params = options.params ?? {};

	const context = {
		requests,
		staticData,
		getCredentials: vi.fn(async () => ({
			apiKey: 'umk_test_secret',
			baseUrl: 'https://unimsg.test/api/public/v1/',
		})),
		getNode: () => ({
			id: 'node-1',
			name: 'Unimsg',
			type: 'unimsg',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
		getExecutionId: () => 'exec-1',
		getWorkflow: () => ({ id: 'wf-1', name: 'My flow' }),
		getInputData: () => (options.items ?? [{}]).map((json) => ({ json })),
		getNodeParameter: (name: string, _index?: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getNodeWebhookUrl: () => 'https://n8n.test/webhook/abc',
		getWorkflowStaticData: () => staticData,
		continueOnFail: () => options.continueOnFail ?? false,
		helpers: {
			httpRequestWithAuthentication: vi.fn(
				async (_credential: string, request: IHttpRequestOptions) => {
					requests.push(request);
					return options.handler ? options.handler(request) : {};
				},
			),
			returnJsonArray: (data: IDataObject | IDataObject[]) =>
				(Array.isArray(data) ? data : [data]).map((json) => ({ json })),
			constructExecutionMetaData: (
				data: Array<{ json: IDataObject }>,
				meta: { itemData: unknown },
			) => data.map((item) => ({ ...item, pairedItem: meta.itemData })),
		},
	};
	return context;
}

/** Route table helper: `route({ 'GET /contacts': () => ({...}) })`. */
export function route(table: Record<string, Handler>): Handler {
	return (request) => {
		const path = new URL(request.url).pathname.replace('/api/public/v1', '');
		const key = `${request.method} ${path}`;
		const handler = table[key];
		if (!handler) throw new Error(`Unexpected request: ${key}`);
		return handler(request);
	};
}
