import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { wbBody } from '../lib/api';
import { collectOffset } from '../lib/pagination';
import { checkLength, compact, readDate, readLimit, requireText } from '../lib/params';
import { toItem, toItems } from './types';

/** `take` is at most 5000 and `skip` at most 199 990 (WB spec of GET /api/v1/feedbacks). */
export const FEEDBACK_PAGE = 5000;
export const FEEDBACK_MAX_SKIP = 199990;
/** Length of an answer to a feedback (WB spec of POST /api/v1/feedbacks/answer). */
export const ANSWER_MIN = 2;
export const ANSWER_MAX = 5000;

interface FeedbackList {
	data?: { feedbacks?: IDataObject[] | null };
}

function readFilters(ctx: IExecuteFunctions, i: number): IDataObject {
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	return compact({
		nmId: (filters.nmId as number) || undefined,
		order: filters.order as string,
		dateFrom: readDate(ctx, filters.dateFrom, 'Created After', i),
		dateTo: readDate(ctx, filters.dateTo, 'Created Before', i),
	});
}

async function list(
	ctx: IExecuteFunctions,
	i: number,
	path: string,
	qs: IDataObject,
): Promise<INodeExecutionData[]> {
	const feedbacks = await collectOffset<IDataObject>(
		async (skip, take) => {
			const body = await wbBody<FeedbackList>(ctx, {
				section: 'feedbacks',
				method: 'GET',
				path,
				qs: { ...qs, take, skip },
				itemIndex: i,
			});
			return body?.data?.feedbacks ?? [];
		},
		{ pageSize: FEEDBACK_PAGE, limit: readLimit(ctx, i), maxOffset: FEEDBACK_MAX_SKIP },
	);
	return toItems(feedbacks, i);
}

export async function getAll(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const isAnswered = ctx.getNodeParameter('isAnswered', i, false) as boolean;
	return list(ctx, i, '/api/v1/feedbacks', { isAnswered, ...readFilters(ctx, i) });
}

export async function getArchived(
	ctx: IExecuteFunctions,
	i: number,
): Promise<INodeExecutionData[]> {
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	return list(
		ctx,
		i,
		'/api/v1/feedbacks/archive',
		compact({ nmId: (filters.nmId as number) || undefined, order: filters.order as string }),
	);
}

export async function get(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const id = requireText(ctx, ctx.getNodeParameter('feedbackId', i), 'Feedback ID', i);
	const body = await wbBody<{ data?: IDataObject }>(ctx, {
		section: 'feedbacks',
		method: 'GET',
		path: '/api/v1/feedback',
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
		path: '/api/v1/feedbacks/count-unanswered',
		itemIndex: i,
	});
	return [toItem(body?.data ?? {}, i)];
}

async function sendAnswer(
	ctx: IExecuteFunctions,
	i: number,
	method: 'POST' | 'PATCH',
): Promise<{ id: string }> {
	const id = requireText(ctx, ctx.getNodeParameter('feedbackId', i), 'Feedback ID', i);
	const text = checkLength(
		ctx,
		requireText(ctx, ctx.getNodeParameter('text', i), 'Text', i),
		'Text',
		i,
		ANSWER_MIN,
		ANSWER_MAX,
	);
	await wbBody(ctx, {
		section: 'feedbacks',
		method,
		path: '/api/v1/feedbacks/answer',
		body: { id, text },
		write: true,
		itemIndex: i,
	});
	return { id };
}

export async function answer(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const { id } = await sendAnswer(ctx, i, 'POST');
	return [toItem({ id, answered: true }, i)];
}

/**
 * WB answers 204 to an edit it does not apply (an answer under moderation, an answer already
 * edited, a wrong ID), so the answer is read first and its `editable` flag decides.
 */
async function assertEditable(ctx: IExecuteFunctions, i: number): Promise<void> {
	const id = requireText(ctx, ctx.getNodeParameter('feedbackId', i), 'Feedback ID', i);
	const body = await wbBody<{ data?: { answer?: { editable?: boolean; state?: string } | null } }>(
		ctx,
		{ section: 'feedbacks', method: 'GET', path: '/api/v1/feedback', qs: { id }, itemIndex: i },
	);
	const current = body?.data?.answer;
	if (!current) {
		throw new NodeOperationError(ctx.getNode(), `Feedback ${id} has no answer to edit`, {
			description: 'Use the Answer operation instead.',
			itemIndex: i,
		});
	}
	if (current.editable === false) {
		throw new NodeOperationError(
			ctx.getNode(),
			`Wildberries does not allow editing the answer to feedback ${id} now`,
			{
				description: `Answer state: ${current.state ?? 'unknown'}. WB lets you edit an answer once within 60 days, and not while it is under moderation (state "reviewRequired").`,
				itemIndex: i,
			},
		);
	}
}

export async function editAnswer(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	await assertEditable(ctx, i);
	const { id } = await sendAnswer(ctx, i, 'PATCH');
	return [toItem({ id, edited: true }, i)];
}
