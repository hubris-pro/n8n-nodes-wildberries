import type { IDataObject } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import * as feedback from '../nodes/Wildberries/operations/feedback';
import * as order from '../nodes/Wildberries/operations/order';
import * as price from '../nodes/Wildberries/operations/price';
import * as product from '../nodes/Wildberries/operations/product';
import * as question from '../nodes/Wildberries/operations/question';
import * as stock from '../nodes/Wildberries/operations/stock';
import { fakeContext, ok, routes } from './helpers';

const range = (from: number, n: number) => Array.from({ length: n }, (_, k) => ({ id: from + k }));

describe('Feedback', () => {
	it('getAll pages by take/skip and sends the filters', async () => {
		const { ctx, calls } = fakeContext(
			{
				isAnswered: false,
				returnAll: true,
				filters: { nmId: 42, order: 'dateDesc', dateFrom: '2026-12-01T00:00:00', dateTo: 0 },
			},
			routes({
				'GET /api/v1/feedbacks': (call) =>
					ok({ data: { feedbacks: range(Number(call.qs.skip), call.qs.skip === 0 ? 5000 : 3) } }),
			}),
			{ timezone: 'Europe/Moscow' },
		);
		const out = await feedback.getAll(ctx, 0);
		expect(out).toHaveLength(5003);
		expect(calls.map((c) => c.qs)).toEqual([
			{
				isAnswered: false,
				nmId: 42,
				order: 'dateDesc',
				dateFrom: Date.UTC(2026, 10, 30, 21) / 1000,
				take: 5000,
				skip: 0,
			},
			{
				isAnswered: false,
				nmId: 42,
				order: 'dateDesc',
				dateFrom: Date.UTC(2026, 10, 30, 21) / 1000,
				take: 5000,
				skip: 5000,
			},
		]);
		expect(out[0].pairedItem).toEqual({ item: 0 });
	});

	it('getAll asks only for the limit', async () => {
		const { ctx, calls } = fakeContext(
			{ isAnswered: true, returnAll: false, limit: 7 },
			routes({ 'GET /api/v1/feedbacks': ok({ data: { feedbacks: range(0, 7) } }) }),
		);
		expect(await feedback.getAll(ctx, 0)).toHaveLength(7);
		expect(calls[0].qs).toEqual({ isAnswered: true, take: 7, skip: 0 });
	});

	it('getAll stops at the skip limit of WB', async () => {
		const { ctx, calls } = fakeContext(
			{ returnAll: true },
			routes({
				'GET /api/v1/feedbacks': (call) =>
					ok({ data: { feedbacks: range(0, Number(call.qs.take)) } }),
			}),
		);
		await feedback.getAll(ctx, 0);
		expect(Math.max(...calls.map((c) => Number(c.qs.skip)))).toBeLessThanOrEqual(199990);
		expect(calls).toHaveLength(40);
	});

	it('answer checks the text length before the request', async () => {
		const { ctx, calls } = fakeContext({ feedbackId: 'f1', text: 'a' }, () => ok({}));
		await expect(feedback.answer(ctx, 0)).rejects.toThrow('2 to 5000 characters');
		const long = fakeContext({ feedbackId: 'f1', text: 'x'.repeat(5001) }, () => ok({}));
		await expect(feedback.answer(long.ctx, 0)).rejects.toThrow('got 5001');
		expect(calls).toHaveLength(0);
	});

	it('answer posts the text and returns the ID', async () => {
		const { ctx, calls } = fakeContext(
			{ feedbackId: 'f1', text: 'Спасибо за отзыв!' },
			routes({ 'POST /api/v1/feedbacks/answer': { statusCode: 204 } }),
		);
		expect((await feedback.answer(ctx, 0))[0].json).toEqual({ id: 'f1', answered: true });
		expect(calls[0].body).toEqual({ id: 'f1', text: 'Спасибо за отзыв!' });
	});

	it('editAnswer reads the answer, then uses PATCH', async () => {
		const { ctx, calls } = fakeContext(
			{ feedbackId: 'f1', text: 'Новый ответ' },
			routes({
				'GET /api/v1/feedback': ok({ data: { answer: { text: 'Старый', editable: true } } }),
				'PATCH /api/v1/feedbacks/answer': { statusCode: 204 },
			}),
		);
		expect((await feedback.editAnswer(ctx, 0))[0].json).toEqual({ id: 'f1', edited: true });
		expect(calls.map((c) => c.method)).toEqual(['GET', 'PATCH']);
	});

	it('editAnswer refuses an answer WB will not change (it answers 204 anyway)', async () => {
		const { ctx, calls } = fakeContext(
			{ feedbackId: 'f1', text: 'Новый ответ' },
			routes({
				'GET /api/v1/feedback': ok({
					data: { answer: { text: 'Старый', state: 'reviewRequired', editable: false } },
				}),
			}),
		);
		await expect(feedback.editAnswer(ctx, 0)).rejects.toThrow('does not allow editing');
		expect(calls).toHaveLength(1);
	});

	it('editAnswer refuses a feedback without an answer', async () => {
		const { ctx } = fakeContext(
			{ feedbackId: 'f1', text: 'Новый ответ' },
			routes({ 'GET /api/v1/feedback': ok({ data: { answer: null } }) }),
		);
		await expect(feedback.editAnswer(ctx, 0)).rejects.toThrow('has no answer to edit');
	});

	it('get returns the data of the feedback', async () => {
		const { ctx, calls } = fakeContext(
			{ feedbackId: 'f1' },
			routes({ 'GET /api/v1/feedback': ok({ data: { id: 'f1', text: 'ok' }, error: false }) }),
		);
		expect((await feedback.get(ctx, 0))[0].json).toEqual({ id: 'f1', text: 'ok' });
		expect(calls[0].qs).toEqual({ id: 'f1' });
	});
});

describe('Question', () => {
	it('getAll keeps take + skip within 10 000', async () => {
		const { ctx, calls } = fakeContext(
			{ isAnswered: false, returnAll: true },
			routes({
				'GET /api/v1/questions': (call) =>
					ok({ data: { questions: range(0, Number(call.qs.take)) } }),
			}),
		);
		expect(await question.getAll(ctx, 0)).toHaveLength(10000);
		expect(calls).toHaveLength(1);
		expect(calls[0].qs).toMatchObject({ take: 10000, skip: 0, isAnswered: false });
	});

	it('answer, reject and markViewed send the three bodies of PATCH /api/v1/questions', async () => {
		const bodies: unknown[] = [];
		const respond = routes({
			'PATCH /api/v1/questions': (call) => {
				bodies.push(call.body);
				return ok({ data: {}, error: false });
			},
		});
		await question.answer(fakeContext({ questionId: 'q', text: 'Да' }, respond).ctx, 0);
		await question.reject(fakeContext({ questionId: 'q', text: 'Не по теме' }, respond).ctx, 0);
		await question.markViewed(fakeContext({ questionId: 'q' }, respond).ctx, 0);
		expect(bodies).toEqual([
			{ id: 'q', answer: { text: 'Да' }, state: 'wbRu' },
			{ id: 'q', answer: { text: 'Не по теме' }, state: 'none' },
			{ id: 'q', wasViewed: true },
		]);
	});
});

describe('Product', () => {
	const card = (nmID: number, vendorCode = `v${nmID}`) => ({ nmID, vendorCode, updatedAt: 'u' });

	it('getAll follows the cursor until total is less than the limit', async () => {
		const pages = [
			{ cards: [card(1), card(2)], cursor: { updatedAt: 'A', nmID: 2, total: 100 } },
			{ cards: [card(3)], cursor: { updatedAt: 'B', nmID: 3, total: 1 } },
		];
		let page = 0;
		const { ctx, calls } = fakeContext(
			{
				returnAll: true,
				filters: { withPhoto: 1, brands: 'A, B', objectIDs: '10,11' },
				options: { locale: 'en' },
			},
			routes({ 'POST /content/v2/get/cards/list': () => ok(pages[page++]) }),
		);
		const out = await product.getAll(ctx, 0);
		expect(out.map((item) => item.json.nmID)).toEqual([1, 2, 3]);
		expect(calls[0].qs).toEqual({ locale: 'en' });
		expect(calls[0].body).toEqual({
			settings: {
				sort: { ascending: false },
				filter: { withPhoto: 1, brands: ['A', 'B'], objectIDs: [10, 11] },
				cursor: { limit: 100 },
			},
		});
		expect((calls[1].body as IDataObject).settings).toMatchObject({
			cursor: { limit: 100, updatedAt: 'A', nmID: 2 },
		});
	});

	it('get returns only an exact match and fails when there is none', async () => {
		const respond = routes({
			'POST /content/v2/get/cards/list': ok({
				cards: [card(1234, 'ART-1'), card(12345, 'ART')],
				cursor: { total: 2 },
			}),
		});
		const byNm = fakeContext({ searchBy: 'nmId', searchValue: '12345' }, respond);
		expect((await product.get(byNm.ctx, 0))[0].json.nmID).toBe(12345);
		expect((byNm.calls[0].body as IDataObject).settings).toMatchObject({
			filter: { textSearch: '12345' },
		});
		const byVendor = fakeContext({ searchBy: 'vendorCode', searchValue: 'ART' }, respond);
		expect((await product.get(byVendor.ctx, 0))[0].json.vendorCode).toBe('ART');
		const none = fakeContext({ searchBy: 'vendorCode', searchValue: 'AR' }, respond);
		await expect(product.get(none.ctx, 0)).rejects.toThrow('No product card');
	});
});

describe('Price', () => {
	it('getAll reads pages of 1000 until an empty page', async () => {
		const { ctx, calls } = fakeContext(
			{ returnAll: true },
			routes({
				'GET /api/v2/list/goods/filter': (call) =>
					ok({
						data: {
							listGoods:
								call.qs.offset === 0 ? range(0, 1000) : call.qs.offset === 1000 ? range(0, 20) : [],
						},
					}),
			}),
		);
		expect(await price.getAll(ctx, 0)).toHaveLength(1020);
		expect(calls.map((c) => c.qs.offset)).toEqual([0, 1000, 1020]);
	});

	it('update sends rows from the fields and returns the upload ID', async () => {
		const { ctx, calls } = fakeContext(
			{
				inputMode: 'fields',
				prices: {
					product: [
						{ nmID: 1, price: '1990', discount: '' },
						{ nmID: 2, price: '', discount: '0' },
					],
				},
			},
			routes({
				'POST /api/v2/upload/task': ok({ data: { id: 77, alreadyExists: false }, error: false }),
			}),
		);
		expect((await price.update(ctx, 0))[0].json).toEqual({
			uploadID: 77,
			alreadyExists: false,
			products: 2,
		});
		expect(calls[0].body).toEqual({
			data: [
				{ nmID: 1, price: 1990 },
				{ nmID: 2, discount: 0 },
			],
		});
	});

	it('update treats 208 as an upload that already exists', async () => {
		const { ctx } = fakeContext(
			{ inputMode: 'json', pricesJson: '[{"nmID":1,"price":100}]' },
			() => ({ statusCode: 208, body: { data: { id: 5, alreadyExists: true }, error: false } }),
		);
		expect((await price.update(ctx, 0))[0].json).toMatchObject({
			uploadID: 5,
			alreadyExists: true,
		});
	});

	it('update refuses rows without a price and a discount before the request', async () => {
		const { ctx, calls } = fakeContext({ inputMode: 'json', pricesJson: [{ nmID: 1 }] }, () =>
			ok({}),
		);
		await expect(price.update(ctx, 0)).rejects.toThrow('set a price, a discount or both');
		expect(calls).toHaveLength(0);
		const many = fakeContext(
			{
				inputMode: 'json',
				pricesJson: Array.from({ length: 1001 }, (_, k) => ({ nmID: k + 1, price: 1 })),
			},
			() => ok({}),
		);
		await expect(price.update(many.ctx, 0)).rejects.toThrow('at most 1000');
	});

	it('getUploadStatus reads the processed upload and lists product errors', async () => {
		const { ctx, calls } = fakeContext(
			{ uploadId: 77 },
			routes({
				'GET /api/v2/history/tasks': ok({ data: { uploadID: 77, status: 5 }, error: false }),
				'GET /api/v2/history/goods/task': ok({
					data: {
						uploadID: 77,
						historyGoods: [
							{ nmID: 1, vendorCode: 'a', status: 2, errorText: '' },
							{ nmID: 2, vendorCode: 'b', status: 3, errorText: 'Price quarantine' },
						],
					},
				}),
			}),
		);
		const json = (await price.getUploadStatus(ctx, 0))[0].json;
		expect(json).toMatchObject({ uploadID: 77, status: 5, processed: true });
		expect(json.errors).toEqual([{ nmID: 2, vendorCode: 'b', errorText: 'Price quarantine' }]);
		expect(calls[1].qs).toEqual({ uploadID: 77, limit: 1000, offset: 0 });
	});

	it('getUploadStatus falls back to the pending uploads', async () => {
		const { ctx, calls } = fakeContext(
			{ uploadId: 77 },
			routes({
				'GET /api/v2/history/tasks': {
					statusCode: 400,
					body: { data: null, error: true, errorText: 'Invalid request parameters' },
				},
				'GET /api/v2/buffer/tasks': ok({ data: { uploadID: 77, status: 1 }, error: false }),
				'GET /api/v2/buffer/goods/task': ok({ data: { bufferGoods: [{ nmID: 1, status: 1 }] } }),
			}),
		);
		const json = (await price.getUploadStatus(ctx, 0))[0].json;
		expect(json).toMatchObject({ status: 1, processed: false, errors: [] });
		expect(calls.map((c) => c.path)).toEqual([
			'/api/v2/history/tasks',
			'/api/v2/buffer/tasks',
			'/api/v2/buffer/goods/task',
		]);
	});
});

describe('Stock', () => {
	it('get posts chrtIds and returns one item per size', async () => {
		const { ctx, calls } = fakeContext(
			{ warehouseId: 9, chrtIds: '11, 12' },
			routes({ 'POST /api/v3/stocks/9': ok({ stocks: [{ chrtId: 11, amount: 3 }] }) }),
		);
		expect((await stock.get(ctx, 0))[0].json).toEqual({ warehouseId: 9, chrtId: 11, amount: 3 });
		expect(calls[0].body).toEqual({ chrtIds: [11, 12] });
	});

	it('update validates the amounts and sends PUT', async () => {
		const { ctx, calls } = fakeContext(
			{ warehouseId: 9, inputMode: 'fields', stocks: { size: [{ chrtId: 11, amount: 5 }] } },
			routes({ 'PUT /api/v3/stocks/9': { statusCode: 204 } }),
		);
		expect((await stock.update(ctx, 0))[0].json).toEqual({ warehouseId: 9, updated: 1 });
		expect(calls[0].body).toEqual({ stocks: [{ chrtId: 11, amount: 5 }] });
		const tooMuch = fakeContext(
			{ warehouseId: 9, inputMode: 'json', stocksJson: [{ chrtId: 11, amount: 100001 }] },
			() => ok({}),
		);
		await expect(stock.update(tooMuch.ctx, 0)).rejects.toThrow('0 to 100000');
	});

	it('delete sends the size IDs in the body', async () => {
		const { ctx, calls } = fakeContext(
			{ warehouseId: 9, chrtIds: '11' },
			routes({ 'DELETE /api/v3/stocks/9': { statusCode: 204 } }),
		);
		await stock.remove(ctx, 0);
		expect(calls[0].body).toEqual({ chrtIds: [11] });
	});

	it('explains a stock conflict answered as an array of errors', async () => {
		const { ctx } = fakeContext(
			{ warehouseId: 9, inputMode: 'fields', stocks: { size: [{ chrtId: 11, amount: 5 }] } },
			() => ({
				statusCode: 409,
				body: [{ code: 'SKUNotFound', message: 'Size not found', data: [] }],
			}),
		);
		await expect(stock.update(ctx, 0)).rejects.toThrow('Size not found (SKUNotFound)');
	});
});

describe('Order', () => {
	it('getAll follows next until a short page', async () => {
		const { ctx, calls } = fakeContext(
			{ returnAll: true, filters: {} },
			routes({
				'GET /api/v3/orders': (call) =>
					call.qs.next === 0
						? ok({ next: 555, orders: range(0, 1000) })
						: ok({ next: 556, orders: range(0, 2) }),
			}),
		);
		expect(await order.getAll(ctx, 0)).toHaveLength(1002);
		expect(calls.map((c) => c.qs)).toEqual([
			{ limit: 1000, next: 0 },
			{ limit: 1000, next: 555 },
		]);
	});

	it('getAll refuses a period longer than 30 days', async () => {
		const { ctx, calls } = fakeContext(
			{
				returnAll: true,
				filters: { dateFrom: '2026-01-01T00:00:00Z', dateTo: '2026-03-01T00:00:00Z' },
			},
			() => ok({}),
		);
		await expect(order.getAll(ctx, 0)).rejects.toThrow('at most 30 days');
		expect(calls).toHaveLength(0);
	});

	it('getStatuses posts order IDs', async () => {
		const { ctx, calls } = fakeContext(
			{ orderIds: '1 2,3' },
			routes({ 'POST /api/v3/orders/status': ok({ orders: [{ id: 1, wbStatus: 'waiting' }] }) }),
		);
		expect(await order.getStatuses(ctx, 0)).toHaveLength(1);
		expect(calls[0].body).toEqual({ orders: [1, 2, 3] });
	});

	it('getBalance reads finance-api', async () => {
		const { ctx, calls } = fakeContext(
			{},
			routes({
				'GET /api/v1/account/balance': ok({ currency: 'RUB', current: 10, for_withdraw: 5 }),
			}),
		);
		expect((await order.getBalance(ctx, 0))[0].json).toEqual({
			currency: 'RUB',
			current: 10,
			for_withdraw: 5,
		});
		expect(calls[0].host).toBe('finance-api.wildberries.ru');
	});
});
