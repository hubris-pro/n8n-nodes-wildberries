import type { INodeProperties } from 'n8n-workflow';
import { inputModeField, limitField, returnAllField, show } from './shared';

export const priceOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['price'] } },
	options: [
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List products with their prices and discounts',
			action: 'Get many prices',
		},
		{
			name: 'Get Upload Status',
			value: 'getUploadStatus',
			description: 'Check how a price upload was processed and which products failed',
			action: 'Get a price upload status',
		},
		{
			name: 'Update',
			value: 'update',
			description: 'Set prices and discounts of products (an upload, processed by WB later)',
			action: 'Update prices',
		},
	],
	default: 'getAll',
};

export const priceFields: INodeProperties[] = [
	// Get Many
	returnAllField('price', ['getAll']),
	limitField('price', ['getAll']),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('price', ['getAll']),
		options: [
			{
				displayName: 'WB Article (nmID)',
				name: 'nmId',
				type: 'number',
				default: 0,
				description: 'Only this product',
			},
		],
	},

	// Update
	inputModeField('price', ['update']),
	{
		displayName: 'Prices',
		name: 'prices',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Product',
		default: {},
		description: 'Up to 1000 products. Each needs a price, a discount or both.',
		displayOptions: { show: { resource: ['price'], operation: ['update'], inputMode: ['fields'] } },
		options: [
			{
				displayName: 'Product',
				name: 'product',
				values: [
					{
						displayName: 'Discount, %',
						name: 'discount',
						type: 'string',
						default: '',
						placeholder: '15',
						description: 'Whole number of percent. Leave empty to keep the current discount.',
					},
					{
						displayName: 'Price',
						name: 'price',
						type: 'string',
						default: '',
						placeholder: '1990',
						description:
							'Whole number, in the currency of the seller account. Leave empty to keep the current price.',
					},
					{
						displayName: 'WB Article (nmID)',
						name: 'nmID',
						type: 'number',
						default: 0,
					},
				],
			},
		],
	},
	{
		displayName: 'Prices (JSON)',
		name: 'pricesJson',
		type: 'json',
		required: true,
		default: '[]',
		placeholder: '[{ "nmID": 123456, "price": 1990, "discount": 15 }]',
		description:
			'Array of up to 1000 objects with nmID and a price, a discount or both (whole numbers)',
		displayOptions: { show: { resource: ['price'], operation: ['update'], inputMode: ['json'] } },
	},

	// Get Upload Status
	{
		displayName: 'Upload ID',
		name: 'uploadId',
		type: 'number',
		required: true,
		default: 0,
		description: 'The "uploadID" returned by Update',
		displayOptions: show('price', ['getUploadStatus']),
	},
];
