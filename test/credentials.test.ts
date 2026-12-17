import { describe, expect, it } from 'vitest';
import { WildberriesApi } from '../credentials/WildberriesApi.credentials';
import { USER_AGENT } from '../nodes/Wildberries/lib/api';

describe('WildberriesApi credential', () => {
	const credential = new WildberriesApi();

	it('sends the token as it is in the Authorization header (no Bearer)', () => {
		expect(credential.authenticate).toEqual({
			type: 'generic',
			properties: { headers: { Authorization: '={{$credentials.token}}' } },
		});
	});

	it('keeps the token secret and has the sandbox switch off by default', () => {
		const token = credential.properties.find((p) => p.name === 'token')!;
		expect(token.typeOptions).toEqual({ password: true });
		expect(token.required).toBe(true);
		expect(credential.properties.find((p) => p.name === 'sandbox')!.default).toBe(false);
	});

	it('tests the token with /ping, on the sandbox host when the sandbox is on', () => {
		const request = credential.test.request;
		expect(request.method).toBe('GET');
		expect(request.url).toBe('/ping');
		expect(request.baseURL).toContain('https://feedbacks-api-sandbox.wildberries.ru');
		expect(request.baseURL).toContain('https://common-api.wildberries.ru');
		expect(request.url).not.toContain('seller-info');
	});

	it('marks the test request with the same User-Agent as the node', () => {
		expect(credential.test.request.headers).toEqual({ 'User-Agent': USER_AGENT });
	});
});
