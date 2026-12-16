import type { IDataObject, IPollFunctions } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { pickNew, SEEN_MAX, type PollState } from '../nodes/WildberriesTrigger/lib/state';
import { WildberriesTrigger } from '../nodes/WildberriesTrigger/WildberriesTrigger.node';
import { fakeContext, ok, routes, type Responder } from './helpers';

const trigger = new WildberriesTrigger();

function pollContext(
	params: IDataObject,
	respond: Responder,
	staticData: IDataObject,
	mode: 'trigger' | 'manual' = 'trigger',
) {
	const made = fakeContext(params, respond, {
		extra: { getWorkflowStaticData: () => staticData, getMode: () => mode },
	});
	return { ...made, ctx: made.ctx as unknown as IPollFunctions };
}

const feedback = (id: string, minute: number) => ({
	id,
	text: `text ${id}`,
	createdDate: new Date(Date.UTC(2026, 11, 17, 10, minute)).toISOString(),
});

describe('pickNew', () => {
	const c = (id: string, t: number) => ({ id, t, json: { id } });

	it('reports nothing on the first call and remembers the position', () => {
		const state: PollState = {};
		expect(pickNew(state, [c('a', 10), c('b', 20)], 99)).toEqual([]);
		expect(state.floor).toBe(20);
		expect(state.seen?.map((e) => e.id)).toEqual(['b', 'a']);
	});

	it('uses the current time as the floor when the first call finds nothing', () => {
		const state: PollState = {};
		pickNew(state, [], 500);
		expect(state.floor).toBe(500);
	});

	it('reports unseen items oldest first, once', () => {
		const state: PollState = {};
		pickNew(state, [c('a', 10)], 0);
		expect(pickNew(state, [c('c', 30), c('b', 20), c('a', 10)], 0).map((x) => x.id)).toEqual([
			'b',
			'c',
		]);
		expect(pickNew(state, [c('c', 30), c('b', 20)], 0)).toEqual([]);
	});

	it('keeps an item that appears late (moderation) when it is newer than the floor', () => {
		const state: PollState = {};
		pickNew(state, [c('a', 10)], 0);
		pickNew(state, [c('b', 50)], 0);
		expect(pickNew(state, [c('late', 20)], 0).map((x) => x.id)).toEqual(['late']);
	});

	it('forgets IDs beyond the limit and never reports them again', () => {
		const state: PollState = {};
		pickNew(state, [c('old', 1)], 0);
		const many = Array.from({ length: SEEN_MAX + 5 }, (_, k) => c(`n${k}`, 100 + k));
		expect(pickNew(state, many, 0)).toHaveLength(SEEN_MAX + 5);
		expect(state.seen).toHaveLength(SEEN_MAX);
		expect(state.floor).toBeGreaterThan(1);
		expect(pickNew(state, [c('old', 1), c('n0', 100)], 0)).toEqual([]);
	});
});

describe('Wildberries Trigger', () => {
	it('first poll makes one request, returns nothing; the next poll returns only new feedbacks', async () => {
		const staticData: IDataObject = {};
		let list = [feedback('a', 1), feedback('b', 0)];
		const respond = routes({ 'GET /api/v1/feedbacks': () => ok({ data: { feedbacks: list } }) });
		const first = pollContext({ event: 'newFeedback' }, respond, staticData);
		expect(await trigger.poll.call(first.ctx)).toBeNull();
		expect(first.calls).toHaveLength(1);
		expect(first.calls[0].qs).toEqual({ isAnswered: false, order: 'dateDesc', take: 500, skip: 0 });

		list = [feedback('c', 5), ...list];
		const second = pollContext({ event: 'newFeedback' }, respond, staticData);
		const out = await trigger.poll.call(second.ctx);
		expect(out?.[0].map((item) => item.json.id)).toEqual(['c']);

		const third = pollContext({ event: 'newFeedback' }, respond, staticData);
		expect(await trigger.poll.call(third.ctx)).toBeNull();
	});

	it('starts over when the event changes', async () => {
		const staticData: IDataObject = { event: 'newFeedback', floor: 1, seen: [{ id: 'q', t: 1 }] };
		const respond = routes({
			'GET /api/v1/questions': ok({ data: { questions: [feedback('q', 1)] } }),
		});
		const { ctx } = pollContext(
			{ event: 'newQuestion', options: { take: 20 } },
			respond,
			staticData,
		);
		expect(await trigger.poll.call(ctx)).toBeNull();
		expect(staticData.event).toBe('newQuestion');
	});

	it('a manual run returns the newest item even if it is not new, and keeps the state', async () => {
		const staticData: IDataObject = {};
		const respond = routes({
			'GET /api/v3/orders/new': ok({
				orders: [
					{ id: 1, createdAt: '2026-12-17T10:00:00Z' },
					{ id: 2, createdAt: '2026-12-17T11:00:00Z' },
				],
			}),
		});
		const { ctx } = pollContext({ event: 'newOrder' }, respond, staticData, 'manual');
		const out = await trigger.poll.call(ctx);
		expect(out?.[0].map((item) => item.json.id)).toEqual([2]);
		expect(staticData).toEqual({});
	});

	it('a manual run without any item explains it', async () => {
		const respond = routes({ 'GET /api/v1/feedbacks': ok({ data: { feedbacks: [] } }) });
		const { ctx } = pollContext({ event: 'newFeedback' }, respond, {}, 'manual');
		await expect(trigger.poll.call(ctx)).rejects.toThrow('no unanswered feedbacks yet');
	});

	it('chat: stores next, sends it on the next poll and skips non-buyer messages', async () => {
		const staticData: IDataObject = {};
		const events = [
			{ eventID: 'e1', sender: 'client', addTimestamp: Date.now() + 1000 },
			{ eventID: 'e2', sender: 'seller', addTimestamp: Date.now() + 2000 },
		];
		// A stale `next` (older than the poll start) must not move the position back.
		let answer = { result: { next: 111, totalEvents: 0, events: [] as IDataObject[] } };
		const respond = routes({ 'GET /api/v1/seller/events': () => ok(answer) });

		const before = Date.now();
		const first = pollContext({ event: 'newChatMessage' }, respond, staticData);
		expect(await trigger.poll.call(first.ctx)).toBeNull();
		const stored = staticData.next as number;
		expect(stored).toBeGreaterThanOrEqual(before);

		const later = stored + 60_000;
		answer = { result: { next: later, totalEvents: 2, events } };
		const second = pollContext({ event: 'newChatMessage' }, respond, staticData);
		const out = await trigger.poll.call(second.ctx);
		expect(second.calls[0].qs).toEqual({ next: stored });
		expect(out?.[0].map((item) => item.json.eventID)).toEqual(['e1']);
		expect(staticData.next).toBe(later);
	});

	it('chat: dates an event by addTimestamp (ms), not by addTime rounded to seconds', async () => {
		const now = Date.now();
		const staticData: IDataObject = { event: 'newChatMessage', floor: now, seen: [], next: now };
		const second = new Date(Math.floor(now / 1000) * 1000).toISOString();
		const respond = routes({
			'GET /api/v1/seller/events': ok({
				result: {
					next: now + 1000,
					totalEvents: 1,
					events: [{ eventID: 'e1', sender: 'client', addTimestamp: now + 200, addTime: second }],
				},
			}),
		});
		const { ctx } = pollContext({ event: 'newChatMessage' }, respond, staticData);
		const out = await trigger.poll.call(ctx);
		expect(out?.[0].map((item) => item.json.eventID)).toEqual(['e1']);
	});

	it('chat: can include seller messages', async () => {
		const staticData: IDataObject = { event: 'newChatMessage', floor: 0, seen: [], next: 5 };
		const respond = routes({
			'GET /api/v1/seller/events': ok({
				result: {
					next: 6,
					totalEvents: 1,
					events: [{ eventID: 'e', sender: 'seller', addTimestamp: 10 }],
				},
			}),
		});
		const { ctx } = pollContext(
			{ event: 'newChatMessage', options: { onlyBuyerMessages: false } },
			respond,
			staticData,
		);
		expect((await trigger.poll.call(ctx))?.[0]).toHaveLength(1);
	});

	it('a 429 fails at once with advice about the poll interval', async () => {
		const respond: Responder = () => ({
			statusCode: 429,
			headers: { 'x-ratelimit-retry': '3' },
			body: {},
		});
		for (const event of ['newFeedback', 'newOrder', 'newChatMessage']) {
			const { ctx, calls } = pollContext({ event }, respond, {});
			const error = await trigger.poll.call(ctx).catch((e) => e);
			expect(error.message).toMatch(/rate limit/);
			expect(error.description).toMatch(/poll interval/);
			expect(calls).toHaveLength(1);
		}
	});

	it('a 5xx is not repeated within one poll', async () => {
		const { ctx, calls } = pollContext(
			{ event: 'newOrder' },
			() => ({ statusCode: 502, body: {} }),
			{},
		);
		await expect(trigger.poll.call(ctx)).rejects.toThrow();
		expect(calls).toHaveLength(1);
	});
});
