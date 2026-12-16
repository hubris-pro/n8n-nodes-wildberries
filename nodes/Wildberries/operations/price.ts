import type { IDataObject, IExecuteFunctions, INodeExecutionData, JsonObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { wbBody, wbRequest } from '../lib/api';
import { collectOffset } from '../lib/pagination';
import { parseId, parseJson, readLimit } from '../lib/params';
import { toItem, toItems } from './types';

/** `limit` of the price lists and the number of products in one upload (WB spec). */
export const PRICE_PAGE = 1000;
export const UPLOAD_MAX = 1000;

interface GoodsPage {
	data?: { listGoods?: IDataObject[] | null };
}

export async function getAll(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	const nmId = (filters.nmId as number) || undefined;
	const goods = await collectOffset<IDataObject>(
		async (offset, limit) => {
			const body = await wbBody<GoodsPage>(ctx, {
				section: 'prices',
				method: 'GET',
				path: '/api/v2/list/goods/filter',
				qs: { limit, offset, ...(nmId ? { filterNmID: nmId } : {}) },
				itemIndex: i,
			});
			return body?.data?.listGoods ?? [];
		},
		// The WB docs say to read until an empty page.
		{ pageSize: PRICE_PAGE, limit: readLimit(ctx, i), stopOnShortPage: nmId !== undefined },
	);
	return toItems(goods, i);
}

interface PriceRow {
	nmID: number;
	price?: number;
	discount?: number;
}

/** Validate the upload rows: a WB article and a price, a discount or both, as whole numbers. */
export function validatePriceRows(rows: unknown, fail: (message: string) => never): PriceRow[] {
	if (!Array.isArray(rows))
		fail('Prices must be an array of objects with nmID, price and discount');
	const list = rows as unknown[];
	if (list.length === 0) fail('Add at least one product');
	if (list.length > UPLOAD_MAX)
		fail(`WB accepts at most ${UPLOAD_MAX} products per upload, got ${list.length}`);
	return list.map((row, index) => {
		const at = `Product ${index + 1}`;
		if (!row || typeof row !== 'object') fail(`${at} is not an object`);
		const { nmID, price, discount } = row as IDataObject;
		const number = (value: unknown, label: string): number | undefined => {
			if (value === undefined || value === null || value === '') return undefined;
			const n = Number(value);
			if (!Number.isInteger(n) || n < 0)
				fail(`${at}: ${label} must be a whole number, got "${String(value)}"`);
			return n;
		};
		const id = number(nmID, 'nmID');
		if (!id) fail(`${at}: nmID is required`);
		const out: PriceRow = { nmID: id as number };
		const p = number(price, 'price');
		const d = number(discount, 'discount');
		if (p === undefined && d === undefined) fail(`${at}: set a price, a discount or both`);
		if (p !== undefined) out.price = p;
		if (d !== undefined) out.discount = d;
		return out;
	});
}

export async function update(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const fail = (message: string): never => {
		throw new NodeOperationError(ctx.getNode(), message, { itemIndex: i });
	};
	const mode = ctx.getNodeParameter('inputMode', i, 'fields') as string;
	const raw =
		mode === 'json'
			? parseJson(ctx, ctx.getNodeParameter('pricesJson', i), 'Prices (JSON)', i)
			: ((ctx.getNodeParameter('prices', i, {}) as { product?: IDataObject[] }).product ?? []);
	const data = validatePriceRows(raw, fail);
	// 208 means WB already has the same upload; it answers with the same ID.
	const response = await wbRequest<{ data?: { id?: number; alreadyExists?: boolean } }>(ctx, {
		section: 'prices',
		method: 'POST',
		path: '/api/v2/upload/task',
		body: { data: data as unknown as IDataObject[] },
		write: true,
		itemIndex: i,
	});
	return [
		toItem(
			{
				uploadID: response.body?.data?.id ?? null,
				alreadyExists: response.body?.data?.alreadyExists === true || response.statusCode === 208,
				products: data.length,
			},
			i,
		),
	];
}

interface TaskAnswer {
	data?: IDataObject | null;
}

type Kind = 'history' | 'buffer';

/** Read the upload from the processed (history) or pending (buffer) list; undefined when absent. */
async function readTask(
	ctx: IExecuteFunctions,
	i: number,
	kind: Kind,
	uploadID: number,
): Promise<IDataObject | undefined> {
	let response;
	try {
		response = await wbRequest<TaskAnswer>(ctx, {
			section: 'prices',
			method: 'GET',
			path: `/api/v2/${kind}/tasks`,
			qs: { uploadID },
			itemIndex: i,
		});
	} catch (error) {
		// The processed list may answer an unknown ID with 400 or 404; then look among pending ones.
		const code = error instanceof NodeApiError ? String(error.httpCode) : '';
		if (kind === 'history' && (code === '400' || code === '404')) return undefined;
		// Already a node error (an API error or a refused token); the lint rule wants it wrapped.
		throw new NodeApiError(ctx.getNode(), error as JsonObject, { itemIndex: i });
	}
	const task = response.body?.data;
	return task && typeof task === 'object' && Object.keys(task).length > 0 ? task : undefined;
}

async function readGoods(
	ctx: IExecuteFunctions,
	i: number,
	kind: Kind,
	uploadID: number,
): Promise<IDataObject[]> {
	const key = kind === 'history' ? 'historyGoods' : 'bufferGoods';
	return collectOffset<IDataObject>(
		async (offset, limit) => {
			const body = await wbBody<{ data?: IDataObject | null }>(ctx, {
				section: 'prices',
				method: 'GET',
				path: `/api/v2/${kind}/goods/task`,
				qs: { uploadID, limit, offset },
				itemIndex: i,
			});
			return (body?.data?.[key] as IDataObject[] | null) ?? [];
		},
		{ pageSize: PRICE_PAGE },
	);
}

export async function getUploadStatus(
	ctx: IExecuteFunctions,
	i: number,
): Promise<INodeExecutionData[]> {
	const uploadID = parseId(ctx, ctx.getNodeParameter('uploadId', i), 'Upload ID', i);
	let kind: Kind = 'history';
	let task = await readTask(ctx, i, 'history', uploadID);
	if (!task) {
		kind = 'buffer';
		task = await readTask(ctx, i, 'buffer', uploadID);
	}
	if (!task) {
		throw new NodeOperationError(
			ctx.getNode(),
			`Upload ${uploadID} is neither among processed nor among pending uploads. WB may not have registered it yet: try again in a minute.`,
			{ itemIndex: i },
		);
	}
	const goods = await readGoods(ctx, i, kind, uploadID);
	const errors = goods
		.filter((good) => good.errorText)
		.map((good) => ({ nmID: good.nmID, vendorCode: good.vendorCode, errorText: good.errorText }));
	return [toItem({ ...task, processed: kind === 'history', goods, errors }, i)];
}
