/** What a Wildberries error answer says, whatever its shape. */
export interface WbErrorInfo {
	/** Main text, e.g. "Invalid request parameters". */
	message?: string;
	/** Further lines: additional errors, details, codes. */
	details: string[];
	requestId?: string;
}

type Obj = Record<string, unknown>;

const isObj = (value: unknown): value is Obj =>
	!!value && typeof value === 'object' && !Array.isArray(value) && !Buffer.isBuffer(value);

const text = (value: unknown): string | undefined => {
	if (typeof value === 'string') return value.trim() || undefined;
	if (typeof value === 'number') return String(value);
	return undefined;
};

/** Parse JSON from a string or buffer body; other bodies are returned as they are. */
export function parseBody(body: unknown): unknown {
	if (Buffer.isBuffer(body) || body instanceof ArrayBuffer) {
		body = Buffer.from(body as Buffer).toString('utf8');
	}
	if (typeof body !== 'string') return body;
	const trimmed = body.trim();
	if (!trimmed) return undefined;
	try {
		return JSON.parse(trimmed) as unknown;
	} catch {
		return trimmed;
	}
}

function describeItem(item: unknown): string | undefined {
	if (typeof item === 'string') return item;
	if (!isObj(item)) return undefined;
	const main = text(item.message) ?? text(item.detail) ?? text(item.errorText) ?? text(item.error);
	const code = text(item.code);
	if (main && code) return `${main} (${code})`;
	return main ?? code ?? JSON.stringify(item).slice(0, 300);
}

/**
 * WB answers errors in several shapes:
 * - `{ error: true, errorText, additionalErrors }`, sometimes with HTTP 200;
 * - `{ title, detail, status, requestId, origin }` (problem+json);
 * - `{ errors: [...] }`;
 * - `{ code, message, data? }`, or an array of these (stock updates);
 * - `{ error: "text" }` (buyer chat).
 */
export function describeWbError(rawBody: unknown): WbErrorInfo {
	const body = parseBody(rawBody);
	const details: string[] = [];
	if (Array.isArray(body)) {
		const lines = body.map(describeItem).filter((line): line is string => !!line);
		return { message: lines[0], details: lines.slice(1) };
	}
	if (typeof body === 'string') return { message: body.slice(0, 500), details };
	if (!isObj(body)) return { details };

	const requestId = text(body.requestId) ?? text(body.requestID);
	let message: string | undefined;
	if (body.error === true || text(body.errorText)) {
		message = text(body.errorText);
	}
	if (!message && typeof body.error === 'string') message = text(body.error);
	if (!message && text(body.title)) {
		message = text(body.title);
		const detail = text(body.detail);
		if (detail) details.push(detail);
	}
	if (!message && text(body.message)) message = text(body.message);
	if (!message && text(body.detail)) message = text(body.detail);

	const extra = Array.isArray(body.additionalErrors)
		? body.additionalErrors
		: Array.isArray(body.errors)
			? body.errors
			: [];
	for (const item of extra) {
		const line = describeItem(item);
		if (line) details.push(line);
	}
	if (!message && details.length > 0) message = details.shift();
	const code = text(body.code);
	if (code && message && !message.includes(code)) details.push(`Code: ${code}`);
	if (!message && code) message = code;
	return { message, details, requestId };
}

/**
 * True when a 2xx body still reports an error with `error: true`. A non-empty `errors` list in a
 * 2xx answer is not a failure: the buyer chat uses it for files that were not attached.
 */
export function isErrorBody(rawBody: unknown): boolean {
	const body = parseBody(rawBody);
	return isObj(body) && body.error === true;
}
