import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { wbBody } from '../lib/api';
import { compact, parseIdList, readLimit, requireText } from '../lib/params';
import { toItem, toItems } from './types';

/** `cursor.limit` is at most 100 (WB spec of POST /content/v2/get/cards/list). */
export const CARDS_PAGE = 100;
/** Get reads at most this many pages of search results looking for an exact match. */
export const GET_MAX_PAGES = 10;

interface Cursor {
	updatedAt?: string;
	nmID?: number;
	total?: number;
}

interface CardsPage {
	cards?: IDataObject[] | null;
	cursor?: Cursor;
}

interface CardsQuery {
	filter: IDataObject;
	ascending: boolean;
	locale?: string;
}

/**
 * Read product cards with the cursor of the WB docs: send `updatedAt` and `nmID` of the last
 * answer, stop when `cursor.total` is less than the requested `limit`. `stop` returns true to
 * stop early.
 */
export async function collectCards(
	ctx: IExecuteFunctions,
	i: number,
	query: CardsQuery,
	limit: number | undefined,
	maxPages = Infinity,
	stop?: (cards: IDataObject[]) => boolean,
): Promise<IDataObject[]> {
	const out: IDataObject[] = [];
	let cursor: Cursor = {};
	for (let page = 0; page < maxPages; page++) {
		const remaining = limit === undefined ? CARDS_PAGE : limit - out.length;
		if (remaining <= 0) break;
		const pageLimit = Math.min(CARDS_PAGE, remaining);
		const body = await wbBody<CardsPage>(ctx, {
			section: 'content',
			method: 'POST',
			path: '/content/v2/get/cards/list',
			qs: query.locale ? { locale: query.locale } : undefined,
			body: {
				settings: {
					sort: { ascending: query.ascending },
					filter: query.filter,
					cursor: compact({ limit: pageLimit, updatedAt: cursor.updatedAt, nmID: cursor.nmID }),
				},
			},
			itemIndex: i,
		});
		const cards = body?.cards ?? [];
		out.push(...cards);
		if (stop?.(cards)) break;
		const next = body?.cursor;
		const total = next?.total ?? cards.length;
		if (cards.length === 0 || total < pageLimit || !next?.updatedAt || !next?.nmID) break;
		cursor = { updatedAt: next.updatedAt, nmID: next.nmID };
	}
	return limit === undefined ? out : out.slice(0, limit);
}

function splitList(value: unknown): string[] {
	return String(value ?? '')
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);
}

export async function getAll(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const filter: IDataObject = { withPhoto: (filters.withPhoto as number) ?? -1 };
	if (filters.textSearch) filter.textSearch = String(filters.textSearch).trim();
	if (splitList(filters.brands).length) filter.brands = splitList(filters.brands);
	if (splitList(filters.objectIDs).length) {
		filter.objectIDs = parseIdList(ctx, filters.objectIDs, 'Subject IDs', i);
	}
	if (splitList(filters.tagIDs).length) {
		filter.tagIDs = parseIdList(ctx, filters.tagIDs, 'Label IDs', i);
	}
	const cards = await collectCards(
		ctx,
		i,
		{ filter, ascending: options.ascending === true, locale: options.locale as string },
		readLimit(ctx, i),
	);
	return toItems(cards, i);
}

export async function get(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const searchBy = ctx.getNodeParameter('searchBy', i, 'nmId') as string;
	const value = requireText(ctx, ctx.getNodeParameter('searchValue', i), 'Value', i);
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	if (searchBy === 'nmId' && !/^\d+$/.test(value)) {
		throw new NodeOperationError(ctx.getNode(), `WB Article must be a number, got "${value}"`, {
			itemIndex: i,
		});
	}
	// The text search also matches barcodes and parts of articles, so the match is checked here.
	const matches = (card: IDataObject) =>
		searchBy === 'nmId' ? String(card.nmID) === value : String(card.vendorCode) === value;
	const cards = await collectCards(
		ctx,
		i,
		{
			filter: { textSearch: value, withPhoto: -1 },
			ascending: false,
			locale: options.locale as string,
		},
		undefined,
		GET_MAX_PAGES,
		(page) => page.some(matches),
	);
	const card = cards.find(matches);
	if (!card) {
		const label = searchBy === 'nmId' ? 'WB article (nmID)' : 'seller article';
		throw new NodeOperationError(
			ctx.getNode(),
			`No product card with the ${label} "${value}". Cards in the trash are not searched.`,
			{ itemIndex: i },
		);
	}
	return [toItem(card, i)];
}
