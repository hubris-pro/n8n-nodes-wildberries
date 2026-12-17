import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class WildberriesApi implements ICredentialType {
	name = 'wildberriesApi';

	displayName = 'Wildberries API';

	icon: Icon = { light: 'file:../icons/wildberries.svg', dark: 'file:../icons/wildberries.svg' };

	documentationUrl = 'https://github.com/hubris-pro/n8n-nodes-wildberries#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Token',
			name: 'token',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Seller account → Profile → API integrations → Create token → "For manual integration". Check the categories the workflow needs (for example Questions and Feedbacks, Buyers Chat, Content, Prices and Discounts, Marketplace, Finance). For your own n8n use a personal token; a basic token works too but has strict limits (feedbacks and questions 5 requests per hour, chat 1 per hour). A test token works only with Sandbox turned on.',
		},
		{
			displayName: 'Sandbox',
			name: 'sandbox',
			type: 'boolean',
			default: false,
			description:
				'Whether to send requests to the WB sandbox (*-sandbox.wildberries.ru) with a test token. Only Content, Prices and Discounts, Marketplace and Questions and Feedbacks have a sandbox.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '={{$credentials.token}}' } },
	};

	// /ping checks the token with any category and is cheap (3 requests per 30 s); the seller-info
	// method would cost one of its 1 request per day for basic tokens.
	test: ICredentialTestRequest = {
		request: {
			method: 'GET',
			baseURL:
				'={{$credentials.sandbox ? "https://feedbacks-api-sandbox.wildberries.ru" : "https://common-api.wildberries.ru"}}',
			url: '/ping',
			headers: { 'User-Agent': 'Hubris (n8n-nodes-wildberries; +https://hubris.pro)' },
		},
	};
}
