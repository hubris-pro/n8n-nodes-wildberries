import { describe, expect, it } from 'vitest';
import { decodeToken, hasBit, tokenProblem } from '../nodes/Wildberries/lib/token';
import { bits, makeToken } from './helpers';

const NOW = 1_800_000_000;

describe('decodeToken', () => {
	it('reads the type, categories, expiry and test flag', () => {
		expect(decodeToken(makeToken({ acc: 3, s: bits(7, 9), exp: NOW + 10, t: false }))).toEqual({
			kind: 'personal',
			scopes: bits(7, 9),
			expiresAt: NOW + 10,
			test: false,
		});
		expect(decodeToken(makeToken({ acc: 1 }))?.kind).toBe('basic');
		expect(decodeToken(makeToken({ acc: 4 }))?.kind).toBe('service');
	});

	it('marks a test token by acc 2 or t true', () => {
		expect(decodeToken(makeToken({ acc: 2 }))?.test).toBe(true);
		expect(decodeToken(makeToken({ t: true }))?.test).toBe(true);
	});

	it('returns undefined for text that is not a JWT', () => {
		expect(decodeToken('not-a-token')).toBeUndefined();
		expect(decodeToken('a.%%%.c')).toBeUndefined();
		expect(decodeToken(`a.${Buffer.from('[1]').toString('base64url')}.c`)).toBeUndefined();
	});

	it('reads high bits such as 30 (read-only) correctly', () => {
		expect(hasBit(bits(30, 1), 30)).toBe(true);
		expect(hasBit(bits(1), 30)).toBe(false);
	});
});

describe('tokenProblem', () => {
	const personal = (s: number, exp = NOW + 100) => ({
		kind: 'personal' as const,
		scopes: s,
		expiresAt: exp,
		test: false,
	});
	const need = { category: 'feedbacks' as const, write: false, sandbox: false, now: NOW };

	it('accepts a token with the category', () => {
		expect(tokenProblem(personal(bits(7)), need)).toBeUndefined();
	});

	it('explains an expired token with its date', () => {
		const exp = Date.UTC(2026, 5, 1) / 1000;
		expect(tokenProblem(personal(bits(7), exp), { ...need, now: exp + 1 })).toMatch(
			/expired on 2026-06-01/,
		);
	});

	it('refuses a test token without the sandbox and a live token with it', () => {
		expect(tokenProblem({ kind: 'test', test: true, scopes: bits(7) }, need)).toMatch(
			/test token.*Sandbox/,
		);
		expect(tokenProblem(personal(bits(7)), { ...need, sandbox: true })).toMatch(
			/sandbox accepts only test tokens/,
		);
		expect(
			tokenProblem({ kind: 'test', test: true, scopes: bits(7) }, { ...need, sandbox: true }),
		).toBeUndefined();
	});

	it('lets a test token into every category of the sandbox (WB sends s=0)', () => {
		const sandboxNeed = { ...need, sandbox: true, write: true };
		expect(tokenProblem({ kind: 'test', test: true, scopes: 0 }, sandboxNeed)).toBeUndefined();
	});

	it('names the missing category', () => {
		expect(tokenProblem(personal(bits(1)), need)).toMatch(/"Questions and Feedbacks" category/);
	});

	it('refuses a read-only token only for writes', () => {
		const readOnly = personal(bits(7, 30));
		expect(tokenProblem(readOnly, need)).toBeUndefined();
		expect(tokenProblem(readOnly, { ...need, write: true })).toMatch(/read-only/);
	});
});
