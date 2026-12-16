import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { wbBody } from '../Wildberries/lib/api';
import { fetchEvents } from '../Wildberries/operations/chat';
import { fetchNewOrders } from '../Wildberries/operations/order';
import { pickNew, stateFor, toMs, type Candidate } from './lib/state';

export const POLL_RATE_HINT =
	'Make the poll interval longer. With a basic token Wildberries allows feedbacks and questions at most once every 12 minutes and the buyer chat once an hour; a personal token allows far more.';

/** One request per poll: no waiting on 429 or 5xx, and advice about the poll interval. */
const POLL_REQUEST = { retry: false, rateLimitHint: POLL_RATE_HINT };

/** How far back the manual run looks for a chat event to show. */
export const MANUAL_CHAT_LOOKBACK_MS = 24 * 3600 * 1000;

type Event = 'newFeedback' | 'newQuestion' | 'newChatMessage' | 'newOrder';

const NOTHING_YET: Record<Event, string> = {
	newFeedback: 'There are no unanswered feedbacks yet, so there is nothing to show',
	newQuestion: 'There are no unanswered questions yet, so there is nothing to show',
	newChatMessage:
		'The first page of chat events of the last 24 hours has no buyer messages, so there is nothing to show',
	newOrder: 'There are no new FBS orders yet, so there is nothing to show',
};

async function fetchList(
	ctx: IPollFunctions,
	kind: 'feedbacks' | 'questions',
	take: number,
): Promise<Candidate[]> {
	const body = await wbBody<{ data?: IDataObject | null }>(ctx, {
		section: 'feedbacks',
		method: 'GET',
		path: `/api/v1/${kind}`,
		qs: { isAnswered: false, order: 'dateDesc', take, skip: 0 },
		...POLL_REQUEST,
	});
	const list = (body?.data?.[kind] as IDataObject[] | null | undefined) ?? [];
	return list.map((json) => ({
		id: String(json.id),
		t: toMs(json.createdDate) ?? Date.now(),
		json,
	}));
}

async function fetchOrders(ctx: IPollFunctions): Promise<Candidate[]> {
	const orders = await fetchNewOrders(ctx, undefined, POLL_REQUEST);
	return orders.map((json) => ({
		id: String(json.id),
		t: toMs(json.createdAt) ?? Date.now(),
		json,
	}));
}

function eventCandidates(events: IDataObject[]): Candidate[] {
	return events.map((json) => ({
		id: String(json.eventID),
		// addTimestamp is in ms; addTime is rounded to seconds and would fall under the first floor.
		t: toMs(json.addTimestamp) ?? toMs(json.addTime) ?? Date.now(),
		json,
	}));
}

export class WildberriesTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wildberries Trigger',
		name: 'wildberriesTrigger',
		icon: { light: 'file:../../icons/wildberries.svg', dark: 'file:../../icons/wildberries.svg' },
		group: ['trigger'],
		version: [1],
		subtitle: '={{$parameter["event"]}}',
		description:
			'Starts the workflow on new feedbacks, questions, buyer chat messages or FBS orders on Wildberries (checked by polling)',
		defaults: { name: 'Wildberries Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'wildberriesApi', required: true }],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'New Chat Message',
						value: 'newChatMessage',
						description: 'A new event in the buyer chat',
					},
					{
						name: 'New FBS Order',
						value: 'newOrder',
						description: 'A new FBS assembly order',
					},
					{
						name: 'New Feedback',
						value: 'newFeedback',
						description: 'A new unanswered feedback',
					},
					{
						name: 'New Question',
						value: 'newQuestion',
						description: 'A new unanswered question',
					},
				],
				default: 'newFeedback',
			},
			{
				displayName:
					'WB limits how often it can be asked. With a basic token set the poll interval to at least 12 minutes for feedbacks and questions and 1 hour for the chat.',
				name: 'limitsNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Items per Poll',
						name: 'take',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 10000 },
						default: 500,
						description:
							'How many of the newest unanswered feedbacks or questions each poll reads (one request). Items older than this window are not seen.',
						displayOptions: { show: { '/event': ['newFeedback', 'newQuestion'] } },
					},
					{
						displayName: 'Only Buyer Messages',
						name: 'onlyBuyerMessages',
						type: 'boolean',
						default: true,
						description:
							'Whether to skip messages of the seller and of Wildberries and start only on messages of buyers',
						displayOptions: { show: { '/event': ['newChatMessage'] } },
					},
				],
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event') as Event;
		const options = this.getNodeParameter('options', {}) as IDataObject;
		const manual = this.getMode() === 'manual';
		const now = Date.now();
		const onlyBuyer = event === 'newChatMessage' && options.onlyBuyerMessages !== false;
		const isBuyerMessage = (c: Candidate) => !onlyBuyer || c.json.sender === 'client';
		// A manual run shows data but never moves the saved position.
		const state = manual ? undefined : stateFor(this.getWorkflowStaticData('node'), event);

		let candidates: Candidate[];
		let next: number | undefined;
		if (event === 'newChatMessage') {
			const start = state ? (state.next ?? now) : now - MANUAL_CHAT_LOOKBACK_MS;
			const page = await fetchEvents(this, start, undefined, POLL_REQUEST);
			candidates = eventCandidates(page.events);
			// Never move back: a stale `next` from WB would make every later poll re-read old pages.
			next = Math.max(page.next ?? 0, start);
		} else if (event === 'newOrder') {
			candidates = await fetchOrders(this);
		} else {
			const max = event === 'newFeedback' ? 5000 : 10000;
			const take = Math.min(Math.max(Number(options.take) || 500, 1), max);
			candidates = await fetchList(this, event === 'newFeedback' ? 'feedbacks' : 'questions', take);
		}

		if (!state) {
			const shown = candidates.filter(isBuyerMessage);
			if (shown.length === 0) throw new NodeOperationError(this.getNode(), NOTHING_YET[event]);
			const latest = shown.reduce((a, b) => (b.t >= a.t ? b : a));
			return [[{ json: latest.json }]];
		}

		if (next !== undefined) state.next = next;
		const fresh = pickNew(state, candidates, now).filter(isBuyerMessage);
		if (fresh.length === 0) return null;
		return [fresh.map((c) => ({ json: c.json }))];
	}
}
