/**
 * Wildberries API tokens are JWTs. The payload tells the token type, the categories it opens and
 * whether it is read-only, so most "wrong token" mistakes can be explained before a request is
 * sent (a refused request costs 10 requests of the rate limit).
 */

/** Bit positions of the `s` field (WB docs: "Как устроен токен"). */
export const CATEGORY = {
	content: 1,
	analytics: 2,
	prices: 3,
	marketplace: 4,
	statistics: 5,
	promotion: 6,
	feedbacks: 7,
	chat: 9,
	supplies: 10,
	returns: 11,
	documents: 12,
	finance: 13,
	users: 16,
} as const;

export type Category = keyof typeof CATEGORY;

export const CATEGORY_LABELS: Record<Category, string> = {
	content: 'Content',
	analytics: 'Analytics',
	prices: 'Prices and Discounts',
	marketplace: 'Marketplace',
	statistics: 'Statistics',
	promotion: 'Promotion',
	feedbacks: 'Questions and Feedbacks',
	chat: 'Buyers Chat',
	supplies: 'Supplies',
	returns: 'Buyers Returns',
	documents: 'Documents',
	finance: 'Finance',
	users: 'Users',
};

const READ_ONLY_BIT = 30;

export type TokenKind = 'basic' | 'test' | 'personal' | 'service';

const KINDS: Record<number, TokenKind> = { 1: 'basic', 2: 'test', 3: 'personal', 4: 'service' };

export interface TokenInfo {
	/** Undefined when `acc` is missing or unknown. */
	kind?: TokenKind;
	/** The `s` bit mask; undefined when missing. */
	scopes?: number;
	/** Expiry in unix seconds; undefined when missing. */
	expiresAt?: number;
	/** `t` is true for test (sandbox) tokens. */
	test: boolean;
}

/** Decode the JWT payload without checking the signature; undefined when it is not a JWT. */
export function decodeToken(token: string): TokenInfo | undefined {
	const parts = String(token ?? '')
		.trim()
		.split('.');
	if (parts.length !== 3 || !parts[1]) return undefined;
	let payload: Record<string, unknown>;
	try {
		const parsed = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as unknown;
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
		payload = parsed as Record<string, unknown>;
	} catch {
		return undefined;
	}
	const num = (value: unknown) =>
		typeof value === 'number' && Number.isFinite(value) ? value : undefined;
	const acc = num(payload.acc);
	const kind = acc === undefined ? undefined : KINDS[acc];
	return {
		kind,
		scopes: num(payload.s),
		expiresAt: num(payload.exp),
		test: payload.t === true || kind === 'test',
	};
}

/** Whether bit `position` is set in `mask` (positions go up to 30, past what `&` handles safely for 31). */
export function hasBit(mask: number, position: number): boolean {
	return Math.floor(mask / 2 ** position) % 2 === 1;
}

export interface TokenRequirement {
	category?: Category;
	write: boolean;
	sandbox: boolean;
	/** Current time in unix seconds. */
	now: number;
}

/** Why the token cannot make this request, or undefined when it can (or when nothing is known). */
export function tokenProblem(info: TokenInfo, need: TokenRequirement): string | undefined {
	if (info.expiresAt !== undefined && info.expiresAt <= need.now) {
		const date = new Date(info.expiresAt * 1000).toISOString().slice(0, 10);
		return `The Wildberries token expired on ${date}. Create a new token in the seller account (Profile → API integrations) and update the credential.`;
	}
	if (info.test && !need.sandbox) {
		return 'This is a test token: it works only with the WB sandbox. Turn on "Sandbox" in the credential, or use a personal or basic token.';
	}
	if (!info.test && info.kind !== undefined && need.sandbox) {
		return 'The sandbox accepts only test tokens. Turn off "Sandbox" in the credential, or create a test token.';
	}
	// A test token carries s=0 but opens every category in the sandbox.
	if (info.test) return undefined;
	if (need.category && info.scopes !== undefined && !hasBit(info.scopes, CATEGORY[need.category])) {
		return `The token has no access to the "${CATEGORY_LABELS[need.category]}" category. Create a token with this category checked.`;
	}
	if (need.write && info.scopes !== undefined && hasBit(info.scopes, READ_ONLY_BIT)) {
		return 'The token is read-only, and this operation changes data. Create a token with the "Read and write" access level.';
	}
	return undefined;
}
