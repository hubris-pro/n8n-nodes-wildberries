import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wbRequest, type WbRequestOptions } from '../nodes/Wildberries/lib/api';
import { describeWbError } from '../nodes/Wildberries/lib/errors';
import { bits, fakeContext, makeToken, ok, type FakeResponse } from './helpers';

const sleepMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('n8n-workflow', async (importOriginal) => ({
	...(await importOriginal<typeof import('n8n-workflow')>()),
	sleep: sleepMock,
}));

beforeEach(() => sleepMock.mockClear());

const feedbacks: WbRequestOptions = {
	section: 'feedbacks',
	method: 'GET',
	path: '/api/v1/feedbacks/count-unanswered',
};

const answers = (...responses: FakeResponse[]) => {
	let n = 0;
	return () => responses[Math.min(n++, responses.length - 1)];
};

describe('describeWbError', () => {
	it('reads { error: true, errorText, additionalErrors }', () => {
		expect(
			describeWbError({
				error: true,
				errorText: 'Bad id',
				additionalErrors: ['x'],
				requestId: 'r1',
			}),
		).toEqual({ message: 'Bad id', details: ['x'], requestId: 'r1' });
	});

	it('reads problem+json', () => {
		expect(
			describeWbError({
				title: 'unauthorized',
				detail: 'token expired',
				status: 401,
				requestId: 'r',
			}),
		).toEqual({ message: 'unauthorized', details: ['token expired'], requestId: 'r' });
	});

	it('reads { errors: [...] }, { code, message } and arrays of them', () => {
		expect(describeWbError({ errors: ['first', 'second'] })).toMatchObject({
			message: 'first',
			details: ['second'],
		});
		expect(describeWbError({ code: 'NotFound', message: 'Not found' })).toMatchObject({
			message: 'Not found',
			details: ['Code: NotFound'],
		});
		expect(
			describeWbError([
				{ code: 'SKUNotFound', message: 'Size not found', data: [] },
				{ code: 'Other', message: 'Second' },
			]),
		).toMatchObject({ message: 'Size not found (SKUNotFound)', details: ['Second (Other)'] });
	});

	it('reads { error: "text" }, JSON text and buffers', () => {
		expect(describeWbError({ error: 'bad replySign' }).message).toBe('bad replySign');
		expect(describeWbError('{"errorText":"oops","error":true}').message).toBe('oops');
		expect(describeWbError(Buffer.from('{"title":"t"}')).message).toBe('t');
		expect(describeWbError('plain text').message).toBe('plain text');
	});
});

describe('wbRequest', () => {
	it('sends the request to the section host with the credential', async () => {
		const { ctx, calls } = fakeContext({}, () => ok({ data: { countUnanswered: 1 } }));
		const res = await wbRequest(ctx, { ...feedbacks, qs: { a: 1 } });
		expect(res.body).toEqual({ data: { countUnanswered: 1 } });
		expect(calls[0].credential).toBe('wildberriesApi');
		expect(calls[0].url).toBe(
			'https://feedbacks-api.wildberries.ru/api/v1/feedbacks/count-unanswered',
		);
		expect(calls[0].qs).toEqual({ a: 1 });
		expect(calls[0].options).toMatchObject({
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
		});
	});

	it('marks every request with the Hubris User-Agent', async () => {
		const { ctx, calls } = fakeContext({}, () => ok({}));
		await wbRequest(ctx, { section: 'feedbacks', method: 'GET', path: '/x' });
		expect(calls[0].options.headers).toMatchObject({
			'User-Agent': 'Hubris (n8n-nodes-wildberries; +https://hubris.pro)',
		});
	});

	it('uses the sandbox host with a test token', async () => {
		const token = makeToken({ acc: 2, s: bits(1, 3, 4, 7), t: true });
		const { ctx, calls } = fakeContext({}, () => ok({}), { token, sandbox: true });
		await wbRequest(ctx, { section: 'content', method: 'POST', path: '/x', body: {} });
		expect(calls[0].host).toBe('content-api-sandbox.wildberries.ru');
	});

	it('refuses sections without a sandbox before sending anything', async () => {
		const token = makeToken({ acc: 2, s: bits(9, 13), t: true });
		for (const section of ['chat', 'finance'] as const) {
			const { ctx, calls } = fakeContext({}, () => ok({}), { token, sandbox: true });
			const error = await wbRequest(ctx, { section, method: 'GET', path: '/x' }).catch((e) => e);
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toMatch(/not available in the WB sandbox/);
			expect(calls).toHaveLength(0);
		}
	});

	it('checks the token before the request', async () => {
		const token = makeToken({ acc: 3, s: bits(1) });
		const { ctx, calls } = fakeContext({}, () => ok({}), { token });
		await expect(wbRequest(ctx, feedbacks)).rejects.toThrow(/Questions and Feedbacks/);
		expect(calls).toHaveLength(0);
	});

	it('sends a token it cannot decode as it is', async () => {
		const { ctx, calls } = fakeContext({}, () => ok({}), { token: 'opaque' });
		await wbRequest(ctx, feedbacks);
		expect(calls).toHaveLength(1);
	});

	it('treats error: true in an HTTP 200 answer as an error', async () => {
		const { ctx } = fakeContext({}, () =>
			ok({ data: null, error: true, errorText: 'Something went wrong', additionalErrors: null }),
		);
		const error = await wbRequest(ctx, feedbacks).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('Wildberries (Questions and Feedbacks): Something went wrong');
	});

	it('turns a 4xx answer into an error with the WB text and request ID, without retrying', async () => {
		const { ctx, calls } = fakeContext({}, () => ({
			statusCode: 403,
			body: { title: 'forbidden', detail: 'scope not allowed', requestId: 'abc' },
		}));
		const error = await wbRequest(ctx, feedbacks).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('Wildberries (Questions and Feedbacks): forbidden');
		expect(error.description).toContain('scope not allowed');
		expect(error.description).toContain('Request ID: abc');
		expect(error.httpCode).toBe('403');
		expect(calls).toHaveLength(1);
		expect(sleepMock).not.toHaveBeenCalled();
	});

	it('waits and repeats a 429 with a short X-Ratelimit-Retry, at most twice', async () => {
		const limited = { statusCode: 429, headers: { 'x-ratelimit-retry': '2' }, body: {} };
		const { ctx, calls } = fakeContext({}, answers(limited, limited, ok({ fine: true })));
		await expect(wbRequest(ctx, feedbacks)).resolves.toMatchObject({ body: { fine: true } });
		expect(calls).toHaveLength(3);
		expect(sleepMock.mock.calls.map((c) => c[0])).toEqual([2000, 2000]);

		const again = fakeContext({}, () => limited);
		await expect(wbRequest(again.ctx, feedbacks)).rejects.toThrow(/rate limit/);
		expect(again.calls).toHaveLength(3);
	});

	it('fails at once on a 429 with a long wait and explains it', async () => {
		const token = makeToken({ acc: 1, s: bits(7) });
		const { ctx, calls } = fakeContext(
			{},
			() => ({
				statusCode: 429,
				headers: { 'X-Ratelimit-Retry': '720' },
				body: { title: 'too many requests' },
			}),
			{ token },
		);
		const error = await wbRequest(ctx, feedbacks).catch((e) => e);
		expect(error.message).toBe(
			'Wildberries rate limit reached for the Questions and Feedbacks section. Retry in 720 s (≈ 12 min).',
		);
		expect(error.description).toMatch(/basic token/);
		expect(calls).toHaveLength(1);
		expect(sleepMock).not.toHaveBeenCalled();
	});

	it('does not wait on 429 when retries are off (the trigger) and adds the hint', async () => {
		const { ctx, calls } = fakeContext({}, () => ({
			statusCode: 429,
			headers: { 'x-ratelimit-retry': '1' },
			body: {},
		}));
		const error = await wbRequest(ctx, {
			...feedbacks,
			retry: false,
			rateLimitHint: 'Poll less often',
		}).catch((e) => e);
		expect(error.description).toContain('Poll less often');
		expect(calls).toHaveLength(1);
	});

	it('repeats a read after 5xx with pauses of 1 and 3 s', async () => {
		const down = { statusCode: 502, body: 'Bad Gateway' };
		const { ctx, calls } = fakeContext({}, answers(down, down, ok({ fine: true })));
		await expect(wbRequest(ctx, feedbacks)).resolves.toMatchObject({ body: { fine: true } });
		expect(calls).toHaveLength(3);
		expect(sleepMock.mock.calls.map((c) => c[0])).toEqual([1000, 3000]);
	});

	it('gives up after two repeats of a 5xx', async () => {
		const { ctx, calls } = fakeContext({}, () => ({ statusCode: 500, body: {} }));
		await expect(wbRequest(ctx, feedbacks)).rejects.toThrow(/HTTP 500/);
		expect(calls).toHaveLength(3);
	});

	it('never repeats a write after 5xx', async () => {
		const { ctx, calls } = fakeContext({}, () => ({ statusCode: 503, body: {} }));
		await expect(
			wbRequest(ctx, { section: 'feedbacks', method: 'POST', path: '/x', body: {}, write: true }),
		).rejects.toThrow();
		expect(calls).toHaveLength(1);
	});
});
