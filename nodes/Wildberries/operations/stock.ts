import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { wbBody } from '../lib/api';
import { parseId, parseIdList, parseJson } from '../lib/params';
import { toItem, toItems } from './types';

/** Limits of /api/v3/stocks/{warehouseId} (WB spec). */
export const STOCK_IDS_MAX = 1000;
export const STOCK_AMOUNT_MAX = 100000;

export async function getWarehouses(
	ctx: IExecuteFunctions,
	i: number,
): Promise<INodeExecutionData[]> {
	const warehouses = await wbBody<IDataObject[] | null>(ctx, {
		section: 'marketplace',
		method: 'GET',
		path: '/api/v3/warehouses',
		itemIndex: i,
	});
	return toItems(Array.isArray(warehouses) ? warehouses : [], i);
}

function readWarehouseId(ctx: IExecuteFunctions, i: number): number {
	return parseId(ctx, ctx.getNodeParameter('warehouseId', i), 'Warehouse ID', i);
}

function readSizeIds(ctx: IExecuteFunctions, i: number): number[] {
	return parseIdList(ctx, ctx.getNodeParameter('chrtIds', i), 'Size IDs', i, STOCK_IDS_MAX);
}

export async function get(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const warehouseId = readWarehouseId(ctx, i);
	const body = await wbBody<{ stocks?: IDataObject[] | null }>(ctx, {
		section: 'marketplace',
		method: 'POST',
		path: `/api/v3/stocks/${warehouseId}`,
		body: { chrtIds: readSizeIds(ctx, i) },
		itemIndex: i,
	});
	return toItems(
		(body?.stocks ?? []).map((stock) => ({ warehouseId, ...stock })),
		i,
	);
}

interface StockRow {
	chrtId: number;
	amount: number;
}

/** Validate the rows of a stock update: a size ID and a whole amount of 0 to 100 000. */
export function validateStockRows(rows: unknown, fail: (message: string) => never): StockRow[] {
	if (!Array.isArray(rows)) fail('Stocks must be an array of objects with chrtId and amount');
	const list = rows as unknown[];
	if (list.length === 0) fail('Add at least one size');
	if (list.length > STOCK_IDS_MAX) {
		fail(`WB accepts at most ${STOCK_IDS_MAX} sizes per request, got ${list.length}`);
	}
	return list.map((row, index) => {
		const at = `Size ${index + 1}`;
		if (!row || typeof row !== 'object') fail(`${at} is not an object`);
		const { chrtId, amount } = row as IDataObject;
		const id = Number(chrtId);
		if (!Number.isInteger(id) || id <= 0) fail(`${at}: chrtId must be a positive whole number`);
		const n = Number(amount);
		if (amount === '' || amount === null || !Number.isInteger(n) || n < 0 || n > STOCK_AMOUNT_MAX) {
			fail(`${at}: amount must be a whole number from 0 to ${STOCK_AMOUNT_MAX}`);
		}
		return { chrtId: id, amount: n };
	});
}

export async function update(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const fail = (message: string): never => {
		throw new NodeOperationError(ctx.getNode(), message, { itemIndex: i });
	};
	const warehouseId = readWarehouseId(ctx, i);
	const mode = ctx.getNodeParameter('inputMode', i, 'fields') as string;
	const raw =
		mode === 'json'
			? parseJson(ctx, ctx.getNodeParameter('stocksJson', i), 'Stocks (JSON)', i)
			: ((ctx.getNodeParameter('stocks', i, {}) as { size?: IDataObject[] }).size ?? []);
	const stocks = validateStockRows(raw, fail);
	await wbBody(ctx, {
		section: 'marketplace',
		method: 'PUT',
		path: `/api/v3/stocks/${warehouseId}`,
		body: { stocks: stocks as unknown as IDataObject[] },
		write: true,
		itemIndex: i,
	});
	return [toItem({ warehouseId, updated: stocks.length }, i)];
}

export async function remove(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const warehouseId = readWarehouseId(ctx, i);
	const chrtIds = readSizeIds(ctx, i);
	await wbBody(ctx, {
		section: 'marketplace',
		method: 'DELETE',
		path: `/api/v3/stocks/${warehouseId}`,
		body: { chrtIds },
		write: true,
		itemIndex: i,
	});
	return [toItem({ warehouseId, deleted: chrtIds.length }, i)];
}
