import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	apiError,
	header,
	wbBody,
	wbRequest,
	type WbContext,
	type WbRequestOptions,
} from '../lib/api';
import { isErrorBody, parseBody } from '../lib/errors';
import { requireText } from '../lib/params';
import { toItem, toItems } from './types';

/** Limits of POST /api/v1/seller/message (WB spec). */
export const MESSAGE_MAX = 1000;
export const REPLY_SIGN_MAX = 255;
export const FILE_MAX_BYTES = 5 * 1024 * 1024;
export const FILES_TOTAL_MAX_BYTES = 30 * 1024 * 1024;
export const FILE_TYPES: Record<string, string> = {
	'image/jpeg': 'JPEG',
	'image/jpg': 'JPEG',
	'image/pjpeg': 'JPEG',
	'image/png': 'PNG',
	'application/pdf': 'PDF',
};
/** Safety stop for Return All of chat events: WB pages until it answers with no events. */
export const MAX_EVENT_PAGES = 1000;

interface EventsPage {
	result?: {
		next?: number;
		totalEvents?: number;
		events?: IDataObject[] | null;
	};
}

export async function getAll(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const body = await wbBody<{ result?: IDataObject[] | null }>(ctx, {
		section: 'chat',
		method: 'GET',
		path: '/api/v1/seller/chats',
		itemIndex: i,
	});
	return toItems(body?.result ?? [], i);
}

/** One page of chat events; `next` undefined asks for the first page. */
export async function fetchEvents(
	ctx: WbContext,
	next: number | undefined,
	itemIndex?: number,
	extra: Partial<WbRequestOptions> = {},
): Promise<{ events: IDataObject[]; next?: number; totalEvents: number }> {
	const body = await wbBody<EventsPage>(ctx, {
		section: 'chat',
		method: 'GET',
		path: '/api/v1/seller/events',
		qs: next ? { next } : undefined,
		itemIndex,
		...extra,
	});
	const events = body?.result?.events ?? [];
	return {
		events,
		next: typeof body?.result?.next === 'number' ? body.result.next : undefined,
		totalEvents: body?.result?.totalEvents ?? events.length,
	};
}

export async function getEvents(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const returnAll = ctx.getNodeParameter('returnAll', i, false) as boolean;
	let next = (ctx.getNodeParameter('next', i, 0) as number) || undefined;
	const out: IDataObject[] = [];
	for (let page = 0; page < MAX_EVENT_PAGES; page++) {
		const result = await fetchEvents(ctx, next, i);
		// Every item carries the position after its page, to continue from in the next run.
		out.push(...result.events.map((event) => ({ ...event, next: result.next ?? next })));
		if (!returnAll || result.totalEvents === 0 || result.events.length === 0) break;
		if (result.next === undefined || result.next === next) break;
		next = result.next;
	}
	return toItems(out, i);
}

interface ChatFile {
	name: string;
	mimeType: string;
	buffer: Buffer;
}

async function readFiles(ctx: IExecuteFunctions, i: number, names: string): Promise<ChatFile[]> {
	const fail = (message: string): never => {
		throw new NodeOperationError(ctx.getNode(), message, { itemIndex: i });
	};
	const files: ChatFile[] = [];
	let total = 0;
	for (const field of names
		.split(',')
		.map((n) => n.trim())
		.filter(Boolean)) {
		const binary = ctx.helpers.assertBinaryData(i, field);
		const mimeType = (binary.mimeType ?? '').split(';')[0].trim().toLowerCase();
		const name = binary.fileName || `${field}.${binary.fileExtension ?? 'bin'}`;
		if (!FILE_TYPES[mimeType]) {
			fail(
				`File "${name}" is ${mimeType || 'of an unknown type'}; the WB chat accepts only JPEG, PNG and PDF`,
			);
		}
		const buffer = await ctx.helpers.getBinaryDataBuffer(i, field);
		if (buffer.length > FILE_MAX_BYTES) {
			fail(`File "${name}" is larger than 5 MB, the limit of the WB chat for one file`);
		}
		total += buffer.length;
		if (total > FILES_TOTAL_MAX_BYTES) {
			fail('The files are larger than 30 MB together, the limit of the WB chat for one message');
		}
		files.push({ name, mimeType, buffer });
	}
	return files;
}

/** The multipart body of POST /api/v1/seller/message. */
export function buildMessageForm(replySign: string, message: string, files: ChatFile[]): FormData {
	const form = new FormData();
	form.append('replySign', replySign);
	if (message !== '') form.append('message', message);
	for (const file of files) {
		form.append(
			'file',
			new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }),
			file.name,
		);
	}
	return form;
}

export async function sendMessage(
	ctx: IExecuteFunctions,
	i: number,
): Promise<INodeExecutionData[]> {
	const fail = (message: string): never => {
		throw new NodeOperationError(ctx.getNode(), message, { itemIndex: i });
	};
	const replySign = requireText(ctx, ctx.getNodeParameter('replySign', i), 'Reply Sign', i);
	if (replySign.length > REPLY_SIGN_MAX)
		fail(`Reply Sign is longer than ${REPLY_SIGN_MAX} characters`);
	const message = String(ctx.getNodeParameter('message', i, '') ?? '');
	if ([...message].length > MESSAGE_MAX) {
		fail(`Message is longer than ${MESSAGE_MAX} characters, the limit of the WB chat`);
	}
	const names = String(ctx.getNodeParameter('binaryProperties', i, '') ?? '');
	const files = names.trim() ? await readFiles(ctx, i, names) : [];
	if (message.trim() === '' && files.length === 0) fail('Add a message text or a file');

	const body = await wbBody<{ result?: IDataObject; errors?: string[] | null }>(ctx, {
		section: 'chat',
		method: 'POST',
		path: '/api/v1/seller/message',
		body: buildMessageForm(replySign, message, files),
		write: true,
		itemIndex: i,
	});
	return [toItem({ ...(body?.result ?? {}), errors: body?.errors ?? [] }, i)];
}

const EXTENSIONS: Record<string, string> = {
	'application/pdf': 'pdf',
	'image/jpeg': 'jpg',
	'image/png': 'png',
};

function fileNameFrom(disposition: unknown): string | undefined {
	const value = String(disposition ?? '');
	const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(value);
	if (star) {
		try {
			return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
		} catch {
			return star[1].trim();
		}
	}
	const plain = /filename="?([^";]+)"?/i.exec(value);
	return plain?.[1].trim();
}

export async function downloadFile(
	ctx: IExecuteFunctions,
	i: number,
): Promise<INodeExecutionData[]> {
	const id = requireText(ctx, ctx.getNodeParameter('downloadId', i), 'Download ID', i);
	const field = requireText(
		ctx,
		ctx.getNodeParameter('binaryPropertyName', i, 'data'),
		'Put Output File in Field',
		i,
	);
	const response = await wbRequest<Buffer>(ctx, {
		section: 'chat',
		method: 'GET',
		path: `/api/v1/seller/download/${encodeURIComponent(id)}`,
		binary: true,
		itemIndex: i,
	});
	if (response.statusCode === 202) {
		const info = (parseBody(response.body) ?? {}) as IDataObject;
		throw new NodeOperationError(
			ctx.getNode(),
			`The file is still being checked by WB moderation (${String(info.moderationState ?? 'pending')}). Try again in ${String(info.retrySeconds ?? 30)} s.`,
			{ itemIndex: i },
		);
	}
	const headers = response.headers as IDataObject;
	const mimeType = (header(headers, 'content-type') ?? 'application/octet-stream')
		.split(';')[0]
		.trim();
	const buffer = Buffer.from(response.body);
	// A JSON body is WB explaining a refusal, not the file.
	if (mimeType === 'application/json') {
		const text = buffer.toString('utf8');
		if (isErrorBody(text))
			throw apiError(ctx, { section: 'chat', itemIndex: i }, response.statusCode, text);
	}
	const fileName =
		fileNameFrom(header(headers, 'content-disposition')) ??
		`${id}.${EXTENSIONS[mimeType] ?? 'bin'}`;
	const binary = await ctx.helpers.prepareBinaryData(buffer, fileName, mimeType);
	return [
		{
			json: { downloadId: id, fileName, mimeType, size: buffer.length },
			binary: { [field]: binary },
			pairedItem: { item: i },
		},
	];
}
