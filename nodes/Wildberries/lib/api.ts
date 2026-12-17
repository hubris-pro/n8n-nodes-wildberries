import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';
import { describeWbError, isErrorBody, parseBody } from './errors';
import { decodeToken, tokenProblem, type Category, type TokenInfo } from './token';

export type WbContext = IExecuteFunctions | IPollFunctions;

export const CREDENTIAL = 'wildberriesApi';
/**
 * Every request is marked as coming from Hubris: WB counts the sellers of a service by its
 * User-Agent (rules of the WB catalog of business solutions). Kept without a version so the
 * value stays the same across releases.
 */
export const USER_AGENT = 'Hubris (n8n-nodes-wildberries; +https://hubris.pro)';
const REQUEST_TIMEOUT_MS = 60_000;

export interface SectionInfo {
	host: string;
	/** Whether WB runs a sandbox copy of this host (`<host>-sandbox.wildberries.ru`). */
	sandbox: boolean;
	category?: Category;
	label: string;
}

/** API hosts by section; sandbox hosts exist only where the WB specs list them. */
export const SECTIONS = {
	content: { host: 'content-api', sandbox: true, category: 'content', label: 'Content' },
	prices: {
		host: 'discounts-prices-api',
		sandbox: true,
		category: 'prices',
		label: 'Prices and Discounts',
	},
	marketplace: {
		host: 'marketplace-api',
		sandbox: true,
		category: 'marketplace',
		label: 'Marketplace',
	},
	feedbacks: {
		host: 'feedbacks-api',
		sandbox: true,
		category: 'feedbacks',
		label: 'Questions and Feedbacks',
	},
	chat: { host: 'buyer-chat-api', sandbox: false, category: 'chat', label: 'Buyers Chat' },
	finance: { host: 'finance-api', sandbox: false, category: 'finance', label: 'Finance' },
} satisfies Record<string, SectionInfo>;

export type Section = keyof typeof SECTIONS;

/** Retries on 429 when WB asks to wait at most this long. */
export const MAX_RATE_LIMIT_WAIT_S = 10;
export const MAX_RATE_LIMIT_RETRIES = 2;
/** Pauses before the retries of a read request that failed with 5xx. */
export const SERVER_ERROR_DELAYS_MS = [1000, 3000];

export interface WbRequestOptions {
	section: Section;
	method: IHttpRequestMethods;
	path: string;
	qs?: IDataObject;
	body?: IDataObject | IDataObject[] | FormData;
	/** The request changes data: needs a token with write access and is never repeated on 5xx. */
	write?: boolean;
	/** Answer is a file: the body comes back as a Buffer. */
	binary?: boolean;
	/** False in the trigger: exactly one request, no waiting. */
	retry?: boolean;
	/** Text added to a rate-limit error, e.g. advice about the poll interval. */
	rateLimitHint?: string;
	itemIndex?: number;
}

export interface WbResponse<T = unknown> {
	statusCode: number;
	headers: IDataObject;
	body: T;
}

interface FullResponse {
	statusCode: number;
	headers?: IDataObject;
	body: unknown;
}

export function baseUrl(section: Section, sandbox: boolean): string {
	const { host } = SECTIONS[section];
	return `https://${host}${sandbox ? '-sandbox' : ''}.wildberries.ru`;
}

export function header(headers: IDataObject | undefined, name: string): string | undefined {
	if (!headers) return undefined;
	const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
	const value = key === undefined ? undefined : headers[key];
	return Array.isArray(value) ? String(value[0]) : value === undefined ? undefined : String(value);
}

/** Seconds WB asks to wait after a 429: `X-Ratelimit-Retry`, else `X-Ratelimit-Reset`. */
export function retryAfterSeconds(headers: IDataObject | undefined): number | undefined {
	for (const name of ['x-ratelimit-retry', 'x-ratelimit-reset']) {
		const value = Number(header(headers, name));
		if (header(headers, name) !== undefined && Number.isFinite(value) && value >= 0) return value;
	}
	return undefined;
}

const BASIC_TOKEN_HINT =
	'This is a basic token, whose limits are much lower (for example 5 requests per hour for feedbacks and questions, 1 per hour for the buyer chat). A personal token has the full limits.';

function rateLimitError(
	ctx: WbContext,
	options: WbRequestOptions,
	response: FullResponse,
	token: TokenInfo | undefined,
): NodeApiError {
	const label = SECTIONS[options.section].label;
	const wait = retryAfterSeconds(response.headers);
	const when =
		wait === undefined
			? 'Retry later.'
			: `Retry in ${Math.ceil(wait)} s${wait >= 60 ? ` (≈ ${Math.ceil(wait / 60)} min)` : ''}.`;
	const info = describeWbError(response.body);
	const description = [
		info.message,
		...info.details,
		token?.kind === 'basic' ? BASIC_TOKEN_HINT : undefined,
		options.rateLimitHint,
		info.requestId ? `Request ID: ${info.requestId}` : undefined,
	]
		.filter(Boolean)
		.join('\n');
	return new NodeApiError(ctx.getNode(), toJson(response.body), {
		message: `Wildberries rate limit reached for the ${label} section. ${when}`,
		description,
		httpCode: '429',
		itemIndex: options.itemIndex,
	});
}

/** Hints for HTTP statuses whose WB text does not say what to do. */
const STATUS_HINTS: Record<number, string> = {
	401: 'Either the token is wrong, expired or deleted, or Wildberries closed this section for the seller account (this happens even when the token has the category). Press "Test" in the credential: if it succeeds, the token is fine and the section is closed for the account.',
	402: 'Wildberries asks for a payment for this service (only services from the WB solutions catalog get this error).',
	403: 'Access denied: the token needs the category of this method, the method must be available for this token type, and the user who created the token must still exist.',
	404: 'Not found. Check the IDs in the request.',
	413: 'The request is too large. Send fewer items at once.',
	451: 'The file did not pass WB moderation and cannot be downloaded.',
};

function toJson(body: unknown): JsonObject {
	const parsed = parseBody(body);
	if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as JsonObject;
	return { body: parsed === undefined ? '' : (parsed as string) } as JsonObject;
}

export function apiError(
	ctx: WbContext,
	options: Pick<WbRequestOptions, 'section' | 'itemIndex'>,
	statusCode: number,
	body: unknown,
): NodeApiError {
	const label = SECTIONS[options.section].label;
	const info = describeWbError(body);
	const message = info.message
		? `Wildberries (${label}): ${info.message}`
		: `Wildberries (${label}) answered with HTTP ${statusCode}`;
	const description = [
		...info.details,
		STATUS_HINTS[statusCode],
		info.requestId ? `Request ID: ${info.requestId}` : undefined,
	]
		.filter(Boolean)
		.join('\n');
	return new NodeApiError(ctx.getNode(), toJson(body), {
		message,
		description: description || undefined,
		httpCode: String(statusCode),
		itemIndex: options.itemIndex,
	});
}

interface Credentials {
	token: string;
	sandbox: boolean;
}

async function readCredentials(ctx: WbContext): Promise<Credentials> {
	const credentials = await ctx.getCredentials(CREDENTIAL);
	return { token: String(credentials.token ?? ''), sandbox: credentials.sandbox === true };
}

/** Check the section and the token before anything is sent; WB counts a refused request as 10. */
function precheck(
	ctx: WbContext,
	options: WbRequestOptions,
	credentials: Credentials,
): TokenInfo | undefined {
	const section: SectionInfo = SECTIONS[options.section];
	if (credentials.sandbox && !section.sandbox) {
		throw new NodeOperationError(
			ctx.getNode(),
			`The ${section.label} section is not available in the WB sandbox. Turn off "Sandbox" in the credential and use a personal or basic token.`,
			{ itemIndex: options.itemIndex },
		);
	}
	const token = decodeToken(credentials.token);
	if (!token) return undefined;
	const problem = tokenProblem(token, {
		category: section.category,
		write: options.write === true,
		sandbox: credentials.sandbox,
		now: Math.floor(Date.now() / 1000),
	});
	if (problem)
		throw new NodeOperationError(ctx.getNode(), problem, { itemIndex: options.itemIndex });
	return token;
}

async function send(ctx: WbContext, options: WbRequestOptions, url: string): Promise<FullResponse> {
	const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
	const request: IHttpRequestOptions = {
		method: options.method,
		url,
		qs: options.qs,
		body: options.body,
		headers: {
			'User-Agent': USER_AGENT,
			Accept: options.binary ? '*/*' : 'application/json',
			...(options.body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
		},
		json: !options.binary && !isForm,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		timeout: REQUEST_TIMEOUT_MS,
		...(options.binary ? { encoding: 'arraybuffer' as const } : {}),
	};
	try {
		return (await ctx.helpers.httpRequestWithAuthentication.call(
			ctx,
			CREDENTIAL,
			request,
		)) as FullResponse;
	} catch (error) {
		throw new NodeApiError(ctx.getNode(), error as JsonObject, { itemIndex: options.itemIndex });
	}
}

/**
 * Call a Wildberries API method. Statuses are read from the response itself:
 * - 429: waits and repeats when WB asks for at most 10 s (twice at most), otherwise fails at once;
 * - other 4xx: never repeated (WB counts each as 10 requests);
 * - 5xx: repeated twice (after 1 and 3 s) for requests that only read;
 * - `error: true` in a 2xx answer is an error too.
 */
export async function wbRequest<T = unknown>(
	ctx: WbContext,
	options: WbRequestOptions,
): Promise<WbResponse<T>> {
	const credentials = await readCredentials(ctx);
	const token = precheck(ctx, options, credentials);
	const url = `${baseUrl(options.section, credentials.sandbox)}${options.path}`;
	const retry = options.retry !== false;
	let rateLimitRetries = 0;
	let serverRetries = 0;
	for (;;) {
		const response = await send(ctx, options, url);
		const status = response.statusCode;
		if (status === 429) {
			const wait = retryAfterSeconds(response.headers);
			if (
				retry &&
				wait !== undefined &&
				wait <= MAX_RATE_LIMIT_WAIT_S &&
				rateLimitRetries < MAX_RATE_LIMIT_RETRIES
			) {
				rateLimitRetries++;
				await sleep(Math.max(wait, 1) * 1000);
				continue;
			}
			throw rateLimitError(ctx, options, response, token);
		}
		if (status >= 500) {
			if (retry && !options.write && serverRetries < SERVER_ERROR_DELAYS_MS.length) {
				await sleep(SERVER_ERROR_DELAYS_MS[serverRetries]);
				serverRetries++;
				continue;
			}
			throw apiError(ctx, options, status, response.body);
		}
		if (status >= 400) throw apiError(ctx, options, status, response.body);
		if (!options.binary && isErrorBody(response.body)) {
			throw apiError(ctx, options, status, response.body);
		}
		return {
			statusCode: status,
			headers: response.headers ?? {},
			body: (options.binary ? response.body : parseBody(response.body)) as T,
		};
	}
}

/** Shortcut for the body of a successful answer. */
export async function wbBody<T = IDataObject>(
	ctx: WbContext,
	options: WbRequestOptions,
): Promise<T> {
	return (await wbRequest<T>(ctx, options)).body;
}
