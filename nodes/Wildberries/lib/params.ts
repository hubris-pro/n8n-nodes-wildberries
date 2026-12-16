import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

/** Validate a positive whole number given as a number or text. */
export function parseId(
	ctx: IExecuteFunctions,
	value: unknown,
	label: string,
	itemIndex: number,
): number {
	const text = String(value ?? '').trim();
	if (!/^\d+$/.test(text) || Number(text) === 0) {
		throw new NodeOperationError(
			ctx.getNode(),
			`${label} must be a positive whole number, got "${text}"`,
			{ itemIndex },
		);
	}
	return Number(text);
}

/** Validate a list of positive whole numbers: an array, or text separated by commas or spaces. */
export function parseIdList(
	ctx: IExecuteFunctions,
	value: unknown,
	label: string,
	itemIndex: number,
	max?: number,
): number[] {
	const parts = (Array.isArray(value) ? value : String(value ?? '').split(/[\s,;]+/))
		.map((part) => String(part).trim())
		.filter((part) => part !== '');
	if (parts.length === 0) {
		throw new NodeOperationError(ctx.getNode(), `${label} is required`, { itemIndex });
	}
	if (max !== undefined && parts.length > max) {
		throw new NodeOperationError(
			ctx.getNode(),
			`${label}: Wildberries accepts at most ${max} per request, got ${parts.length}`,
			{ itemIndex },
		);
	}
	return parts.map((part) => parseId(ctx, part, label, itemIndex));
}

/** Validate a non-empty text parameter. */
export function requireText(
	ctx: IExecuteFunctions,
	value: unknown,
	label: string,
	itemIndex: number,
): string {
	const text = String(value ?? '').trim();
	if (text === '') {
		throw new NodeOperationError(ctx.getNode(), `${label} is required`, { itemIndex });
	}
	return text;
}

/** Validate the length of a text against the limits of the WB spec. */
export function checkLength(
	ctx: IExecuteFunctions,
	text: string,
	label: string,
	itemIndex: number,
	min: number,
	max: number,
): string {
	const length = [...text].length;
	if (length < min || length > max) {
		throw new NodeOperationError(
			ctx.getNode(),
			`${label} must be ${min} to ${max} characters long, got ${length}`,
			{ itemIndex },
		);
	}
	return text;
}

/** Read `returnAll` / limit parameters: undefined limit means "everything". */
export function readLimit(
	ctx: IExecuteFunctions,
	itemIndex: number,
	limitName = 'limit',
): number | undefined {
	const returnAll = ctx.getNodeParameter('returnAll', itemIndex, false) as boolean;
	return returnAll ? undefined : (ctx.getNodeParameter(limitName, itemIndex, 50) as number);
}

/** Parse a JSON parameter that may already be an object or array. */
export function parseJson(
	ctx: IExecuteFunctions,
	value: unknown,
	label: string,
	itemIndex: number,
): unknown {
	if (typeof value !== 'string') return value;
	try {
		return JSON.parse(value) as unknown;
	} catch (error) {
		throw new NodeOperationError(
			ctx.getNode(),
			`${label} is not valid JSON: ${(error as Error).message}`,
			{ itemIndex },
		);
	}
}

const NAIVE_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;

/** Offset (ms) of a time zone from UTC at the given instant. */
function zoneOffsetMs(instant: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(new Date(instant));
	const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
	const local = Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour'),
		get('minute'),
		get('second'),
	);
	return local - Math.floor(instant / 1000) * 1000;
}

/**
 * Unix seconds for a date that is a number (already unix seconds), or text. Text with an offset
 * (`Z`, `+03:00`) is an exact moment; text without one is wall-clock time in `timeZone`.
 * Returns undefined for an empty value or 0, and NaN for text that is not a date.
 */
export function toUnixSeconds(value: unknown, timeZone: string): number | undefined {
	if (value === undefined || value === null || value === '' || value === 0) return undefined;
	const text = String(value).trim();
	if (typeof value === 'number' || /^\d+$/.test(text)) return Number(text) || undefined;
	const naive = NAIVE_DATE.exec(text);
	if (!naive) return Math.floor(new Date(text).getTime() / 1000);
	const [, y, mo, d, h = '0', mi = '0', s = '0'] = naive;
	const wallClock = Date.UTC(
		Number(y),
		Number(mo) - 1,
		Number(d),
		Number(h),
		Number(mi),
		Number(s),
	);
	// The offset depends on the instant, so correct the first guess once (matters near DST changes).
	const guess = wallClock - zoneOffsetMs(wallClock, timeZone);
	return Math.floor((wallClock - zoneOffsetMs(guess, timeZone)) / 1000);
}

/** A date parameter as unix seconds; undefined when empty, an error when it is not a date. */
export function readDate(
	ctx: IExecuteFunctions,
	value: unknown,
	label: string,
	itemIndex: number,
): number | undefined {
	const seconds = toUnixSeconds(value, ctx.getTimezone());
	if (seconds !== undefined && !Number.isFinite(seconds)) {
		throw new NodeOperationError(ctx.getNode(), `${label} is not a valid date`, { itemIndex });
	}
	return seconds;
}

/** Drop keys whose value is undefined, null or an empty string. */
export function compact(obj: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const [key, value] of Object.entries(obj)) {
		if (value === undefined || value === null || value === '') continue;
		out[key] = value;
	}
	return out;
}
