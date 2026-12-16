export interface OffsetOptions {
	/** Largest page WB accepts. */
	pageSize: number;
	/** Undefined means everything. */
	limit?: number;
	/** WB caps `skip + take` (questions: 10 000); pages stop there. */
	maxEnd?: number;
	/** WB caps the offset itself (feedbacks: `skip` at most 199 990). */
	maxOffset?: number;
	/**
	 * Stop on a page shorter than asked. Off for methods whose docs say to read until an empty
	 * page; that costs one more request.
	 */
	stopOnShortPage?: boolean;
}

/** Read an offset-paginated list (`skip`/`take`, `offset`/`limit`) page by page. */
export async function collectOffset<T>(
	fetchPage: (offset: number, count: number) => Promise<T[]>,
	options: OffsetOptions,
): Promise<T[]> {
	const out: T[] = [];
	const stopOnShortPage = options.stopOnShortPage !== false;
	let offset = 0;
	for (;;) {
		const remaining = options.limit === undefined ? options.pageSize : options.limit - out.length;
		let count = Math.min(options.pageSize, remaining);
		if (options.maxEnd !== undefined) count = Math.min(count, options.maxEnd - offset);
		if (count <= 0) break;
		if (options.maxOffset !== undefined && offset > options.maxOffset) break;
		const items = await fetchPage(offset, count);
		out.push(...items);
		offset += items.length;
		if (items.length === 0 || (stopOnShortPage && items.length < count)) break;
	}
	return options.limit === undefined ? out : out.slice(0, options.limit);
}
