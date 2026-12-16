import type { INodeProperties } from 'n8n-workflow';
import {
	dateFromField,
	dateToField,
	limitField,
	nmIdField,
	orderField,
	returnAllField,
	show,
} from './shared';

export const feedbackOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['feedback'] } },
	options: [
		{
			name: 'Answer',
			value: 'answer',
			description: 'Answer a feedback of a buyer',
			action: 'Answer a feedback',
		},
		{
			name: 'Count Unanswered',
			value: 'countUnanswered',
			description: 'Count unprocessed feedbacks, in total and for today',
			action: 'Count unanswered feedbacks',
		},
		{
			name: 'Edit Answer',
			value: 'editAnswer',
			description:
				'Change an answer that was already sent. WB allows this once within 60 days of the answer.',
			action: 'Edit a feedback answer',
		},
		{
			name: 'Get',
			value: 'get',
			description: 'Get a feedback by its ID',
			action: 'Get a feedback',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List feedbacks, processed or not',
			action: 'Get many feedbacks',
		},
		{
			name: 'Get Many Archived',
			value: 'getArchived',
			description:
				'List archived feedbacks: answered, unanswered for 30 days, or without text and photos',
			action: 'Get many archived feedbacks',
		},
	],
	default: 'getAll',
};

export const feedbackFields: INodeProperties[] = [
	{
		displayName: 'Feedback ID',
		name: 'feedbackId',
		type: 'string',
		required: true,
		default: '',
		description: 'ID of the feedback, as in the "ID" field of Get Many or the trigger',
		displayOptions: show('feedback', ['get', 'answer', 'editAnswer']),
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		description: 'Text of the answer, 2 to 5000 characters',
		displayOptions: show('feedback', ['answer', 'editAnswer']),
	},
	{
		displayName: 'Processed',
		name: 'isAnswered',
		type: 'boolean',
		default: false,
		description:
			'Whether to list processed feedbacks (answered, or a rating without text) instead of unprocessed ones',
		displayOptions: show('feedback', ['getAll']),
	},
	returnAllField('feedback', ['getAll', 'getArchived']),
	limitField('feedback', ['getAll', 'getArchived'], 200000),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('feedback', ['getAll']),
		options: [dateFromField, dateToField, orderField, nmIdField],
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('feedback', ['getArchived']),
		options: [orderField, nmIdField],
	},
];
