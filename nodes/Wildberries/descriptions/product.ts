import type { INodeProperties } from 'n8n-workflow';
import { limitField, returnAllField, show } from './shared';

export const productOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['product'] } },
	options: [
		{
			name: 'Get',
			value: 'get',
			description: 'Get a product card by its WB article (nmID) or seller article',
			action: 'Get a product',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List product cards (cards in the trash are not included)',
			action: 'Get many products',
		},
	],
	default: 'getAll',
};

const languageField: INodeProperties = {
	displayName: 'Language',
	name: 'locale',
	type: 'options',
	options: [
		{ name: 'Chinese', value: 'zh' },
		{ name: 'English', value: 'en' },
		{ name: 'Russian', value: 'ru' },
	],
	default: 'ru',
	description:
		'Language of the name, value and object fields. The sandbox answers only in Russian.',
};

export const productFields: INodeProperties[] = [
	// Get
	{
		displayName: 'Search By',
		name: 'searchBy',
		type: 'options',
		options: [
			{ name: 'WB Article (nmID)', value: 'nmId' },
			{ name: 'Seller Article (Vendor Code)', value: 'vendorCode' },
		],
		default: 'nmId',
		displayOptions: show('product', ['get']),
	},
	{
		displayName: 'Value',
		name: 'searchValue',
		type: 'string',
		required: true,
		default: '',
		description: 'The article to look for. Only an exact match is returned.',
		displayOptions: show('product', ['get']),
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('product', ['get']),
		options: [languageField],
	},

	// Get Many
	returnAllField('product', ['getAll']),
	limitField('product', ['getAll']),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('product', ['getAll']),
		options: [
			{
				displayName: 'Brands',
				name: 'brands',
				type: 'string',
				default: '',
				description: 'Comma-separated brand names',
			},
			{
				displayName: 'Label IDs',
				name: 'tagIDs',
				type: 'string',
				default: '',
				description: 'Comma-separated IDs of seller labels (tags)',
			},
			{
				displayName: 'Photos',
				name: 'withPhoto',
				type: 'options',
				options: [
					{ name: 'Any', value: -1 },
					{ name: 'Only With Photos', value: 1 },
					{ name: 'Only Without Photos', value: 2 },
				],
				default: -1,
			},
			{
				displayName: 'Search Text',
				name: 'textSearch',
				type: 'string',
				default: '',
				description: 'Seller article, WB article or barcode to search for',
			},
			{
				displayName: 'Subject IDs',
				name: 'objectIDs',
				type: 'string',
				default: '',
				description: 'Comma-separated IDs of subjects (product types)',
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('product', ['getAll']),
		options: [
			languageField,
			{
				displayName: 'Sort',
				name: 'ascending',
				type: 'options',
				options: [
					{ name: 'Recently Changed First', value: false },
					{ name: 'Oldest Change First', value: true },
				],
				default: false,
				description: 'Order by the time the card was last changed',
			},
		],
	},
];
