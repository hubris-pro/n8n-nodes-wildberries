import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { wbBody } from '../lib/api';
import { collectOffset } from '../lib/pagination';
import { compact, readDate, readLimit, requireText } from '../lib/params';
import { toItem, toItems } from './types';

/** `take + skip` may not exceed 10 000 (WB spec of GET /api/v1/questions). */
export const QUESTIONS_MAX = 10000;

interface QuestionList {
	data?: { questions?: IDataObject[] | null };
}

export async function getAll(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const isAnswered = ctx.getNodeParameter('isAnswered', i, false) as boolean;
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	const qs = compact({
		isAnswered,
		nmId: (filters.nmId as number) || undefined,
		order: filters.order as string,
		dateFrom: readDate(ctx, filters.dateFrom, 'Created After', i),
		dateTo: readDate(ctx, filters.dateTo, 'Created Before', i),
	});
	const questions = await collectOffset<IDataObject>(
		async (skip, take) => {
			const body = await wbBody<QuestionList>(ctx, {
				section: 'feedbacks',
				method: 'GET',
				path: '/api/v1/questions',
				qs: { ...qs, take, skip },
				itemIndex: i,
			});
			return body?.data?.questions ?? [];
		},
		{ pageSize: QUESTIONS_MAX, limit: readLimit(ctx, i), maxEnd: QUESTIONS_MAX },
	);
	return toItems(questions, i);
}

export async function get(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const id = requireText(ctx, ctx.getNodeParameter('questionId', i), 'Question ID', i);
	const body = await wbBody<{ data?: IDataObject }>(ctx, {
		section: 'feedbacks',
		method: 'GET',
		path: '/api/v1/question',
		qs: { id },
		itemIndex: i,
	});
	return [toItem(body?.data ?? {}, i)];
}

export async function countUnanswered(
	ctx: IExecuteFunctions,
	i: number,
): Promise<INodeExecutionData[]> {
	const body = await wbBody<{ data?: IDataObject }>(ctx, {
		section: 'feedbacks',
		method: 'GET',
		path: '/api/v1/questions/count-unanswered',
		itemIndex: i,
	});
	return [toItem(body?.data ?? {}, i)];
}

/** PATCH /api/v1/questions does three things depending on the body. */
async function patch(ctx: IExecuteFunctions, i: number, body: IDataObject): Promise<void> {
	await wbBody(ctx, {
		section: 'feedbacks',
		method: 'PATCH',
		path: '/api/v1/questions',
		body,
		write: true,
		itemIndex: i,
	});
}

function readIdAndText(ctx: IExecuteFunctions, i: number): { id: string; text: string } {
	return {
		id: requireText(ctx, ctx.getNodeParameter('questionId', i), 'Question ID', i),
		text: requireText(ctx, ctx.getNodeParameter('text', i), 'Text', i),
	};
}

export async function answer(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const { id, text } = readIdAndText(ctx, i);
	await patch(ctx, i, { id, answer: { text }, state: 'wbRu' });
	return [toItem({ id, answered: true }, i)];
}

export async function reject(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const { id, text } = readIdAndText(ctx, i);
	await patch(ctx, i, { id, answer: { text }, state: 'none' });
	return [toItem({ id, rejected: true }, i)];
}

export async function markViewed(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const id = requireText(ctx, ctx.getNodeParameter('questionId', i), 'Question ID', i);
	await patch(ctx, i, { id, wasViewed: true });
	return [toItem({ id, viewed: true }, i)];
}
