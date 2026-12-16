import type { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import { vi } from 'vitest';

export interface Call {
	credential: string;
	method: string;
	url: string;
	/** Path without host, e.g. /api/v1/feedbacks. */
	path: string;
	host: string;
	qs: IDataObject;
	body: unknown;
	options: IHttpRequestOptions;
}

export interface FakeResponse {
	statusCode?: number;
	headers?: IDataObject;
	body?: unknown;
}

export type Responder = (call: Call) => FakeResponse | Promise<FakeResponse>;

/** JWT with the given payload; the signature is not checked by the node. */
export function makeToken(payload: IDataObject): string {
	const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
	return `${part({ alg: 'ES256', typ: 'JWT' })}.${part(payload)}.signature`;
}

/** Bit mask with the given positions set. */
export const bits = (...positions: number[]) =>
	positions.reduce((mask, position) => mask + 2 ** position, 0);

/** A personal token with every category used by the node. */
export const PERSONAL_TOKEN = makeToken({
	acc: 3,
	s: bits(1, 3, 4, 7, 9, 13),
	exp: 4102444800,
	t: false,
});

export interface FakeOptions {
	token?: string;
	sandbox?: boolean;
	timezone?: string;
	helpers?: IDataObject;
	extra?: IDataObject;
}

/** Fake n8n context: parameters from a map, Wildberries replaced by `respond`. */
export function fakeContext(params: IDataObject, respond: Responder, options: FakeOptions = {}) {
	const calls: Call[] = [];
	const helpers = {
		httpRequestWithAuthentication: vi.fn(
			async (credential: string, request: IHttpRequestOptions) => {
				const url = new URL(String(request.url));
				const call: Call = {
					credential,
					method: String(request.method),
					url: String(request.url),
					path: url.pathname,
					host: url.host,
					qs: (request.qs ?? {}) as IDataObject,
					body: request.body,
					options: request,
				};
				calls.push(call);
				const response = await respond(call);
				return {
					statusCode: response.statusCode ?? 200,
					headers: response.headers ?? {},
					body: response.body,
				};
			},
		),
		assertBinaryData: vi.fn((_i: number, name: string) => ({
			fileName: `${name}.png`,
			mimeType: 'image/png',
		})),
		getBinaryDataBuffer: vi.fn(async () => Buffer.from('bytes')),
		prepareBinaryData: vi.fn(async (buffer: Buffer, fileName: string, mimeType: string) => ({
			data: buffer.toString('base64'),
			fileName,
			mimeType,
		})),
		...(options.helpers ?? {}),
	};
	const ctx = {
		getNode: () => ({
			id: '1',
			name: 'Wildberries',
			type: 'wildberries',
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
		getNodeParameter: (name: string, _i?: unknown, fallback?: unknown) => {
			// Poll functions call getNodeParameter(name, fallback).
			const value = params[name];
			if (value !== undefined) return value;
			return typeof _i === 'number' ? fallback : (_i ?? fallback);
		},
		getTimezone: () => options.timezone ?? 'UTC',
		getCredentials: async () => ({
			token: options.token ?? PERSONAL_TOKEN,
			sandbox: options.sandbox ?? false,
		}),
		helpers,
		...(options.extra ?? {}),
	};
	return { ctx: ctx as unknown as IExecuteFunctions, calls, helpers };
}

/** Answers keyed by "METHOD /path"; unknown requests fail the test. */
export function routes(
	map: Record<string, FakeResponse | ((call: Call) => FakeResponse)>,
): Responder {
	return (call) => {
		const entry = map[`${call.method} ${call.path}`];
		if (entry === undefined) throw new Error(`Unexpected request ${call.method} ${call.path}`);
		return typeof entry === 'function' ? entry(call) : entry;
	};
}

export const ok = (body: unknown): FakeResponse => ({ statusCode: 200, body });
