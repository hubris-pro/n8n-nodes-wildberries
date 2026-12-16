import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { wbBody, type WbContext, type WbRequestOptions } from '../lib/api';
import { parseIdList, readDate, readLimit } from '../lib/params';
import { toItem, toItems } from './types';

/** Limits of the FBS order methods (WB spec). */
export const ORDERS_PAGE = 1000;
export const STATUS_IDS_MAX = 1000;
export const MAX_PERIOD_DAYS = 30;

/** All new FBS assembly orders; WB returns them in one answer. */
export async function fetchNewOrders(
	ctx: WbContext,
	itemIndex?: number,
	extra: Partial<WbRequestOptions> = {},
): Promise<IDataObject[]> {
	const body = await wbBody<{ orders?: IDataObject[] | null }>(ctx, {
		section: 'marketplace',
		method: 'GET',
		path: '/api/v3/orders/new',
		itemIndex,
		...extra,
	});
	return body?.orders ?? [];
}

export async function getNew(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	return toItems(await fetchNewOrders(ctx, i), i);
}

export async function getAll(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	const dateFrom = readDate(ctx, filters.dateFrom, 'Created After', i);
	const dateTo = readDate(ctx, filters.dateTo, 'Created Before', i);
	if (dateFrom && dateTo && dateTo - dateFrom > MAX_PERIOD_DAYS * 86400) {
		throw new NodeOperationError(
			ctx.getNode(),
			`WB returns orders for at most ${MAX_PERIOD_DAYS} days per request; shorten the period`,
			{ itemIndex: i },
		);
	}
	const limit = readLimit(ctx, i);
	const out: IDataObject[] = [];
	let next = 0;
	for (;;) {
		const remaining = limit === undefined ? ORDERS_PAGE : limit - out.length;
		if (remaining <= 0) break;
		const pageLimit = Math.min(ORDERS_PAGE, remaining);
		const body = await wbBody<{ next?: number; orders?: IDataObject[] | null }>(ctx, {
			section: 'marketplace',
			method: 'GET',
			path: '/api/v3/orders',
			qs: {
				limit: pageLimit,
				next,
				...(dateFrom ? { dateFrom } : {}),
				...(dateTo ? { dateTo } : {}),
			},
			itemIndex: i,
		});
		const orders = body?.orders ?? [];
		out.push(...orders);
		if (orders.length < pageLimit || !body?.next || body.next === next) break;
		next = body.next;
	}
	return toItems(limit === undefined ? out : out.slice(0, limit), i);
}

export async function getStatuses(
	ctx: IExecuteFunctions,
	i: number,
): Promise<INodeExecutionData[]> {
	const orders = parseIdList(
		ctx,
		ctx.getNodeParameter('orderIds', i),
		'Order IDs',
		i,
		STATUS_IDS_MAX,
	);
	const body = await wbBody<{ orders?: IDataObject[] | null }>(ctx, {
		section: 'marketplace',
		method: 'POST',
		path: '/api/v3/orders/status',
		body: { orders },
		itemIndex: i,
	});
	return toItems(body?.orders ?? [], i);
}

export async function getBalance(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const body = await wbBody<IDataObject>(ctx, {
		section: 'finance',
		method: 'GET',
		path: '/api/v1/account/balance',
		itemIndex: i,
	});
	return [toItem(body ?? {}, i)];
}
