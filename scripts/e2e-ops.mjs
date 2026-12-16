// End-to-end run of the Wildberries node through a real n8n against the real WB API.
// Env: N8N_URL, N8N_E2E_EMAIL, N8N_E2E_PASSWORD (see lib.mjs), MODE=read|sandbox,
// WB_TOKEN_FILE (MODE=read: personal live token), WB_SANDBOX_TOKEN_FILE (MODE=sandbox: test token),
// ONLY (optional regular expression: run only the matching checks).
// MODE=read only reads the live seller account. Nothing is written there: answers to feedbacks and
// questions in the live account are sent by hand, never by this script.
import { ensureCredential, login, runChain, sleep, testCredential, tokenFrom, wbDirect, wbNode } from './lib.mjs';

const MODE = process.env.MODE ?? 'read';
if (!['read', 'sandbox'].includes(MODE)) throw new Error('MODE must be read or sandbox');
const SANDBOX = MODE === 'sandbox';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
// Pause between checks: the sandbox allows 1 request per second per category.
const PAUSE_MS = Number(process.env.PAUSE_MS ?? 1500);

const token = tokenFrom(SANDBOX ? 'WB_SANDBOX_TOKEN_FILE' : 'WB_TOKEN_FILE');
const credData = { token, sandbox: SANDBOX };

await login();
const cred = await ensureCredential(SANDBOX ? 'WB e2e sandbox' : 'WB e2e live', credData);
const creds = { wildberriesApi: cred };

const report = [];
async function check(name, chain, expect) {
	if (ONLY && !ONLY.test(name)) return undefined;
	const nodes = Array.isArray(chain) ? chain : [chain];
	const r = await runChain(`e2e wb ${name}`, nodes);
	const last = nodes[nodes.length - 1].name;
	const res = r.results[last];
	let ok = false;
	let note = '';
	try {
		const verdict = expect(res, r);
		ok = verdict === true;
		if (typeof verdict === 'string') note = verdict;
	} catch (e) {
		note = `assert threw: ${e.message}`;
	}
	const detail = res?.error
		? `ERR ${res.error.message} | ${res.error.description ?? ''}`
		: JSON.stringify(res?.items?.map((i) => i.json) ?? r.error ?? null).slice(0, 260);
	report.push({ name, ok, note, detail });
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${note}\n      ${detail}`);
	await sleep(PAUSE_MS);
	return res;
}
const first = (res) => res?.items?.[0]?.json ?? {};
const isOk = (res) => !res?.error && res?.status === 'success';
const okList = (max) => (res) => (isOk(res) && res.items.length <= max) || `items=${res?.items?.length}`;
const failsWith = (pattern) => (res) =>
	(!!res?.error && pattern.test(`${res.error.message} ${res.error.description ?? ''}`)) || 'expected an error';
const node = (resource, operation, extra = {}) => wbNode('WB', { resource, operation, ...extra }, creds);

// ---------- Credential ----------
{
	const result = await testCredential(cred, credData);
	const ok = result?.status === 'OK';
	report.push({ name: 'credential test (/ping)', ok, note: '', detail: JSON.stringify(result).slice(0, 200) });
	console.log(`${ok ? 'PASS' : 'FAIL'}  credential test (/ping)\n      ${JSON.stringify(result).slice(0, 200)}`);
}

// ---------- Sandbox setup: a product card and a warehouse ----------
const host = (name) => `https://${name}${SANDBOX ? '-sandbox' : ''}.wildberries.ru`;
if (SANDBOX) {
	const list = await wbDirect(token, 'POST', `${host('content-api')}/content/v2/get/cards/list`, {
		settings: { cursor: { limit: 1 }, filter: { withPhoto: -1 } },
	});
	// The sandbox allows 1 request per second for all methods together.
	await sleep(1500);
	if ((list.json?.cards ?? []).length === 0) {
		const created = await wbDirect(token, 'POST', `${host('content-api')}/content/v2/cards/upload`, [
			{
				subjectID: 105,
				variants: [
					{
						vendorCode: 'n8n-e2e-1',
						title: 'n8n e2e test product',
						description: 'Test product created by the n8n-nodes-wildberries end-to-end script',
						brand: 'n8n e2e',
						dimensions: { length: 10, width: 10, height: 10, weightBrutto: 0.5 },
						sizes: [{ techSize: 'S', wbSize: '42', price: 1000 }],
					},
				],
			},
		]);
		console.log(`setup: card upload HTTP ${created.status} ${JSON.stringify(created.json).slice(0, 200)}`);
		await sleep(5000);
	}
	const warehouses = await wbDirect(token, 'GET', `${host('marketplace-api')}/api/v3/warehouses`);
	if (Array.isArray(warehouses.json) && warehouses.json.length === 0) {
		await sleep(1500);
		const offices = await wbDirect(token, 'GET', `${host('marketplace-api')}/api/v3/offices`);
		await sleep(1500);
		// Sandbox offices are shared by all sellers, so "selected" says nothing about this account.
		const office = (Array.isArray(offices.json) ? offices.json : []).find((o) => o.deliveryType === 1);
		if (office) {
			const created = await wbDirect(token, 'POST', `${host('marketplace-api')}/api/v3/warehouses`, {
				name: 'n8n e2e',
				officeId: office.id,
			});
			console.log(`setup: warehouse HTTP ${created.status} ${JSON.stringify(created.json).slice(0, 200)}`);
		}
	}
	await sleep(PAUSE_MS);
}

// ---------- Feedback / Question ----------
await check('feedback count unanswered', node('feedback', 'countUnanswered'), (r) => isOk(r) && 'countUnanswered' in first(r));
let res = await check('feedback get many (unprocessed, 3)', node('feedback', 'getAll', { isAnswered: false, returnAll: false, limit: 3 }), okList(3));
const feedbackId = first(res).id;
res = await check('feedback get many (processed, 3)', node('feedback', 'getAll', { isAnswered: true, returnAll: false, limit: 3 }), okList(3));
const answeredFeedbackId = feedbackId ?? first(res).id;
await check('feedback get many archived (3)', node('feedback', 'getArchived', { returnAll: false, limit: 3 }), okList(3));
if (answeredFeedbackId) {
	await check('feedback get', node('feedback', 'get', { feedbackId: answeredFeedbackId }), (r) => isOk(r) && first(r).id === answeredFeedbackId);
}
await check('question count unanswered', node('question', 'countUnanswered'), (r) => isOk(r) && 'countUnanswered' in first(r));
res = await check('question get many (3)', node('question', 'getAll', { isAnswered: false, returnAll: false, limit: 3 }), okList(3));
const questionId = first(res).id;
if (questionId) await check('question get', node('question', 'get', { questionId }), (r) => isOk(r) && first(r).id === questionId);
if (SANDBOX && feedbackId) {
	await check('feedback answer (sandbox)', node('feedback', 'answer', { feedbackId, text: 'Спасибо за отзыв! Проверка n8n.' }), isOk);
}
if (SANDBOX && questionId) {
	await check('question mark as viewed (sandbox)', node('question', 'markViewed', { questionId }), isOk);
	await check('question answer (sandbox)', node('question', 'answer', { questionId, text: 'Ответ из проверки n8n.' }), isOk);
}

// ---------- Chat and Finance (no sandbox) ----------
if (SANDBOX) {
	await check('chat get many (sandbox → refused)', node('chat', 'getAll'), failsWith(/not available in the WB sandbox/));
	await check('finance balance (sandbox → refused)', node('finance', 'getBalance'), failsWith(/not available in the WB sandbox/));
} else {
	await check('chat get many', node('chat', 'getAll'), isOk);
	res = await check('chat get events (one page)', node('chat', 'getEvents', { next: 0, returnAll: false }), isOk);
	const file = (res?.items ?? [])
		.map((i) => i.json?.message?.attachments)
		.flatMap((a) => [...(a?.files ?? []), ...(a?.images ?? [])])
		.find((f) => f?.downloadID);
	if (file) {
		await check('chat download file', node('chat', 'downloadFile', { downloadId: file.downloadID }), (r) => isOk(r) && !!r.items[0]?.binary?.data);
	}
	await check('finance balance', node('finance', 'getBalance'), (r) => isOk(r) && 'current' in first(r));
}

// ---------- Product / Price ----------
res = await check('product get many (3)', node('product', 'getAll', { returnAll: false, limit: 3 }), okList(3));
const card = first(res);
if (card.nmID) {
	await check('product get by nmID', node('product', 'get', { searchBy: 'nmId', searchValue: String(card.nmID) }), (r) => isOk(r) && first(r).nmID === card.nmID);
	await check('product get by vendor code', node('product', 'get', { searchBy: 'vendorCode', searchValue: card.vendorCode }), (r) => isOk(r) && first(r).vendorCode === card.vendorCode);
}
await check('product get (missing → error)', node('product', 'get', { searchBy: 'vendorCode', searchValue: 'no-such-article-n8n-e2e' }), failsWith(/No product card/));
await check('price get many (3)', node('price', 'getAll', { returnAll: false, limit: 3 }), okList(3));
if (card.nmID) {
	res = await check('price get many (one nmID)', node('price', 'getAll', { returnAll: true, filters: { nmId: card.nmID } }), (r) => isOk(r) && r.items.length <= 1);
}
// WB refuses a price that is already set, so every run sets the other one of two prices.
const currentPrice = first(res)?.sizes?.[0]?.price;
if (SANDBOX && card.nmID) {
	const newPrice = currentPrice === 1500 ? '1600' : '1500';
	res = await check(
		'price update (sandbox)',
		node('price', 'update', { inputMode: 'fields', prices: { product: [{ nmID: card.nmID, price: newPrice, discount: '10' }] } }),
		(r) => isOk(r) && !!first(r).uploadID,
	);
	const uploadID = first(res).uploadID;
	if (uploadID) {
		await sleep(5000);
		await check('price get upload status (sandbox)', node('price', 'getUploadStatus', { uploadId: uploadID }), (r) => isOk(r) && first(r).uploadID === uploadID);
	}
}

// ---------- Warehouse / Stock ----------
res = await check('warehouse get many', node('warehouse', 'getAll'), isOk);
const warehouseId = first(res).id;
const chrtId = card.sizes?.[0]?.chrtID;
if (warehouseId && chrtId) {
	if (SANDBOX) {
		await check('stock update (sandbox)', node('stock', 'update', { warehouseId, inputMode: 'json', stocksJson: JSON.stringify([{ chrtId, amount: 7 }]) }), isOk);
	}
	await check('stock get', node('stock', 'get', { warehouseId, chrtIds: String(chrtId) }), isOk);
	if (SANDBOX) await check('stock delete (sandbox)', node('stock', 'delete', { warehouseId, chrtIds: String(chrtId) }), isOk);
}

// ---------- Orders ----------
res = await check('order get new', node('order', 'getNew'), isOk);
res = await check('order get many (3)', node('order', 'getAll', { returnAll: false, limit: 3 }), okList(3));
const orderIds = (res?.items ?? []).map((i) => i.json.id).filter(Boolean);
if (orderIds.length) {
	await check('order get statuses', node('order', 'getStatuses', { orderIds: orderIds.join(',') }), (r) => isOk(r) && r.items.length === orderIds.length);
}

const failed = report.filter((r) => !r.ok);
console.log(`\n${report.length - failed.length}/${report.length} passed (MODE=${MODE})`);
if (failed.length) process.exitCode = 1;
