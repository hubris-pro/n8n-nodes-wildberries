import type { INodeProperties } from 'n8n-workflow';
import { dateFromField, dateToField, limitField, returnAllField, show } from './shared';

export const orderOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['order'] } },
	options: [
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List FBS assembly orders created in the last 3 months, without status',
			action: 'Get many orders',
		},
		{
			name: 'Get New',
			value: 'getNew',
			description: 'List all new FBS assembly orders',
			action: 'Get new orders',
		},
		{
			name: 'Get Statuses',
			value: 'getStatuses',
			description: 'Get the seller and WB statuses of FBS assembly orders',
			action: 'Get order statuses',
		},
	],
	default: 'getNew',
};

export const orderFields: INodeProperties[] = [
	returnAllField('order', ['getAll']),
	limitField('order', ['getAll']),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		description: 'WB returns at most 30 days per request; without dates, the last 30 days',
		displayOptions: show('order', ['getAll']),
		options: [dateFromField, dateToField],
	},
	{
		displayName: 'Order IDs',
		name: 'orderIds',
		type: 'string',
		required: true,
		default: '',
		placeholder: '5632423, 5632424',
		description: 'Comma-separated IDs of assembly orders, up to 1000',
		displayOptions: show('order', ['getStatuses']),
	},
];

export const financeOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['finance'] } },
	options: [
		{
			name: 'Get Balance',
			value: 'getBalance',
			description: 'Get the current balance and the amount available to withdraw',
			action: 'Get the balance',
		},
	],
	default: 'getBalance',
};

export const financeFields: INodeProperties[] = [];
