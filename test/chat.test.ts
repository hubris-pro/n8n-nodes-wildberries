import { describe, expect, it, vi } from 'vitest';
import * as chat from '../nodes/Wildberries/operations/chat';
import { fakeContext, ok, routes } from './helpers';

describe('Chat → Send Message', () => {
	const sent = () =>
		routes({
			'POST /api/v1/seller/message': ok({
				result: { addTime: 1, chatID: 'c1', sign: 's' },
				errors: [],
			}),
		});

	it('sends replySign, message and files as multipart form data', async () => {
		const { ctx, calls } = fakeContext(
			{ replySign: 'sign', message: 'Здравствуйте!', binaryProperties: 'photo, doc' },
			sent(),
			{
				helpers: {
					assertBinaryData: vi.fn((_i: number, name: string) =>
						name === 'doc'
							? { fileName: 'act.pdf', mimeType: 'application/pdf' }
							: { fileName: 'p.jpg', mimeType: 'image/jpeg' },
					),
				},
			},
		);
		const out = await chat.sendMessage(ctx, 0);
		expect(out[0].json).toEqual({ addTime: 1, chatID: 'c1', sign: 's', errors: [] });
		const form = calls[0].body as FormData;
		expect(form).toBeInstanceOf(FormData);
		expect(form.get('replySign')).toBe('sign');
		expect(form.get('message')).toBe('Здравствуйте!');
		const files = form.getAll('file') as File[];
		expect(files.map((f) => [f.name, f.type])).toEqual([
			['p.jpg', 'image/jpeg'],
			['act.pdf', 'application/pdf'],
		]);
		expect(calls[0].options.json).toBe(false);
		expect(calls[0].options.headers).not.toHaveProperty('Content-Type');
	});

	it('refuses a message longer than 1000 characters', async () => {
		const { ctx, calls } = fakeContext({ replySign: 's', message: 'я'.repeat(1001) }, sent());
		await expect(chat.sendMessage(ctx, 0)).rejects.toThrow('longer than 1000');
		expect(calls).toHaveLength(0);
	});

	it('refuses files of other types and files over 5 MB', async () => {
		const gif = fakeContext({ replySign: 's', binaryProperties: 'data' }, sent(), {
			helpers: { assertBinaryData: vi.fn(() => ({ fileName: 'a.gif', mimeType: 'image/gif' })) },
		});
		await expect(chat.sendMessage(gif.ctx, 0)).rejects.toThrow('only JPEG, PNG and PDF');

		const big = fakeContext({ replySign: 's', binaryProperties: 'data' }, sent(), {
			helpers: { getBinaryDataBuffer: vi.fn(async () => Buffer.alloc(5 * 1024 * 1024 + 1)) },
		});
		await expect(chat.sendMessage(big.ctx, 0)).rejects.toThrow('larger than 5 MB');
		expect(big.calls).toHaveLength(0);
	});

	it('refuses files over 30 MB together', async () => {
		const names = Array.from({ length: 7 }, (_, k) => `f${k}`).join(',');
		const { ctx, calls } = fakeContext({ replySign: 's', binaryProperties: names }, sent(), {
			helpers: { getBinaryDataBuffer: vi.fn(async () => Buffer.alloc(5 * 1024 * 1024)) },
		});
		await expect(chat.sendMessage(ctx, 0)).rejects.toThrow('larger than 30 MB together');
		expect(calls).toHaveLength(0);
	});

	it('needs a text or a file', async () => {
		const { ctx } = fakeContext({ replySign: 's', message: '  ' }, sent());
		await expect(chat.sendMessage(ctx, 0)).rejects.toThrow('Add a message text or a file');
	});
});

describe('Chat → Get Events', () => {
	it('reads pages until totalEvents is 0 and puts next into every item', async () => {
		const pages: Record<string, unknown> = {
			none: { result: { next: 100, totalEvents: 2, events: [{ eventID: 'a' }, { eventID: 'b' }] } },
			100: { result: { next: 200, totalEvents: 1, events: [{ eventID: 'c' }] } },
			200: { result: { next: 200, totalEvents: 0, events: [] } },
		};
		const { ctx, calls } = fakeContext(
			{ next: 0, returnAll: true },
			routes({ 'GET /api/v1/seller/events': (call) => ok(pages[String(call.qs.next ?? 'none')]) }),
		);
		const out = await chat.getEvents(ctx, 0);
		expect(out.map((item) => item.json)).toEqual([
			{ eventID: 'a', next: 100 },
			{ eventID: 'b', next: 100 },
			{ eventID: 'c', next: 200 },
		]);
		expect(calls.map((c) => c.qs)).toEqual([{}, { next: 100 }, { next: 200 }]);
	});

	it('makes one request without Return All', async () => {
		const { ctx, calls } = fakeContext(
			{ next: 1700000000000, returnAll: false },
			routes({
				'GET /api/v1/seller/events': ok({
					result: { next: 5, totalEvents: 1, events: [{ eventID: 'a' }] },
				}),
			}),
		);
		expect(await chat.getEvents(ctx, 0)).toHaveLength(1);
		expect(calls).toHaveLength(1);
		expect(calls[0].qs).toEqual({ next: 1700000000000 });
	});
});

describe('Chat → Download File', () => {
	it('returns the file as binary data', async () => {
		const { ctx, calls } = fakeContext({ downloadId: 'd 1', binaryPropertyName: 'file' }, () => ({
			statusCode: 200,
			headers: {
				'content-type': 'image/png',
				'content-disposition': 'attachment; filename="photo.png"',
			},
			body: Buffer.from('png'),
		}));
		const out = await chat.downloadFile(ctx, 0);
		expect(calls[0].path).toBe('/api/v1/seller/download/d%201');
		expect(calls[0].options.encoding).toBe('arraybuffer');
		expect(out[0].json).toEqual({
			downloadId: 'd 1',
			fileName: 'photo.png',
			mimeType: 'image/png',
			size: 3,
		});
		expect(out[0].binary?.file).toMatchObject({ fileName: 'photo.png', mimeType: 'image/png' });
	});

	it('treats a JSON error with HTTP 200 as an error, not as a file', async () => {
		const { ctx } = fakeContext({ downloadId: 'd', binaryPropertyName: 'file' }, () => ({
			statusCode: 200,
			headers: { 'Content-Type': 'application/json; charset=utf-8' },
			body: Buffer.from('{"error":true,"errorText":"file not found"}'),
		}));
		await expect(chat.downloadFile(ctx, 0)).rejects.toThrow('file not found');
	});

	it('explains a file that is still moderated (202)', async () => {
		const { ctx } = fakeContext({ downloadId: 'd' }, () => ({
			statusCode: 202,
			body: Buffer.from('{"moderationState":"pending","retrySeconds":30}'),
		}));
		await expect(chat.downloadFile(ctx, 0)).rejects.toThrow('Try again in 30 s');
	});

	it('explains a file that failed moderation (451)', async () => {
		const { ctx } = fakeContext({ downloadId: 'd' }, () => ({
			statusCode: 451,
			body: Buffer.from('{"title":"Unavailable for Legal Reasons","detail":"moderation error"}'),
		}));
		const error = await chat.downloadFile(ctx, 0).catch((e) => e);
		expect(error.message).toContain('Unavailable for Legal Reasons');
		expect(error.description).toContain('did not pass WB moderation');
	});
});
