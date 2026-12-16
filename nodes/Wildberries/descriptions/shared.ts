import type { INodeProperties } from 'n8n-workflow';

/** displayOptions for a field that belongs to the given operations of one resource. */
export function show(resource: string, operations: string[]): INodeProperties['displayOptions'] {
	return { show: { resource: [resource], operation: operations } };
}

export const returnAllField = (resource: string, operations: string[]): INodeProperties => ({
	displayName: 'Return All',
	name: 'returnAll',
	type: 'boolean',
	default: false,
	description: 'Whether to return all results or only up to a given limit',
	displayOptions: show(resource, operations),
});

export const limitField = (
	resource: string,
	operations: string[],
	max = 100000,
): INodeProperties => ({
	displayName: 'Limit',
	name: 'limit',
	type: 'number',
	typeOptions: { minValue: 1, maxValue: max },
	default: 50,
	description: 'Max number of results to return',
	displayOptions: { show: { resource: [resource], operation: operations, returnAll: [false] } },
});

export const orderField: INodeProperties = {
	displayName: 'Sort',
	name: 'order',
	type: 'options',
	options: [
		{ name: 'Newest First', value: 'dateDesc' },
		{ name: 'Oldest First', value: 'dateAsc' },
	],
	default: 'dateDesc',
	description: 'Order by creation date',
};

export const nmIdField: INodeProperties = {
	displayName: 'WB Article (nmID)',
	name: 'nmId',
	type: 'number',
	default: 0,
	description: 'Only for this product: its Wildberries article number',
};

export const dateFromField: INodeProperties = {
	displayName: 'Created After',
	name: 'dateFrom',
	type: 'dateTime',
	default: '',
	description: 'Start of the period. A date without a time zone is read in the workflow time zone.',
};

export const dateToField: INodeProperties = {
	displayName: 'Created Before',
	name: 'dateTo',
	type: 'dateTime',
	default: '',
	description: 'End of the period. A date without a time zone is read in the workflow time zone.',
};

/** Choice between entering rows in the UI and passing a JSON array. */
export const inputModeField = (resource: string, operations: string[]): INodeProperties => ({
	displayName: 'Input Mode',
	name: 'inputMode',
	type: 'options',
	options: [
		{ name: 'Fields', value: 'fields', description: 'Enter rows one by one' },
		{ name: 'JSON', value: 'json', description: 'Pass an array, e.g. from an earlier node' },
	],
	default: 'fields',
	displayOptions: show(resource, operations),
});
