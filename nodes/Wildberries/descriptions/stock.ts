import type { INodeProperties } from 'n8n-workflow';
import { inputModeField, show } from './shared';

export const warehouseOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['warehouse'] } },
	options: [
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List the warehouses of the seller',
			action: 'Get many warehouses',
		},
	],
	default: 'getAll',
};

export const warehouseFields: INodeProperties[] = [];

export const stockOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['stock'] } },
	options: [
		{
			name: 'Delete',
			value: 'delete',
			description:
				'Delete stock records from a seller warehouse. Irreversible: the stock must be uploaded again to sell.',
			action: 'Delete stocks',
		},
		{
			name: 'Get',
			value: 'get',
			description: 'Get stocks of product sizes in a seller warehouse',
			action: 'Get stocks',
		},
		{
			name: 'Update',
			value: 'update',
			description: 'Set stocks of product sizes in a seller warehouse',
			action: 'Update stocks',
		},
	],
	default: 'get',
};

export const stockFields: INodeProperties[] = [
	{
		displayName: 'Warehouse ID',
		name: 'warehouseId',
		type: 'number',
		required: true,
		default: 0,
		description: 'ID of the seller warehouse, from Warehouse → Get Many',
		displayOptions: show('stock', ['get', 'update', 'delete']),
	},
	{
		displayName: 'Size IDs (chrtID)',
		name: 'chrtIds',
		type: 'string',
		required: true,
		default: '',
		placeholder: '12345678, 12345679',
		description: 'Comma-separated IDs of product sizes ("chrtID" in product cards), up to 1000',
		displayOptions: show('stock', ['get', 'delete']),
	},
	inputModeField('stock', ['update']),
	{
		displayName: 'Stocks',
		name: 'stocks',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: 'Add Size',
		default: {},
		description: 'Up to 1000 sizes',
		displayOptions: { show: { resource: ['stock'], operation: ['update'], inputMode: ['fields'] } },
		options: [
			{
				displayName: 'Size',
				name: 'size',
				values: [
					{
						displayName: 'Amount',
						name: 'amount',
						type: 'number',
						typeOptions: { minValue: 0, maxValue: 100000 },
						default: 0,
						description: 'Stock, 0 to 100 000',
					},
					{
						displayName: 'Size ID (chrtID)',
						name: 'chrtId',
						type: 'number',
						default: 0,
					},
				],
			},
		],
	},
	{
		displayName: 'Stocks (JSON)',
		name: 'stocksJson',
		type: 'json',
		required: true,
		default: '[]',
		placeholder: '[{ "chrtId": 12345678, "amount": 10 }]',
		description: 'Array of up to 1000 objects with chrtId and amount (0 to 100 000)',
		displayOptions: { show: { resource: ['stock'], operation: ['update'], inputMode: ['json'] } },
	},
];
