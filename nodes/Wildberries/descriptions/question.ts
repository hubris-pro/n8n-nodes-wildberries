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

export const questionOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['question'] } },
	options: [
		{
			name: 'Answer',
			value: 'answer',
			description:
				'Answer a question, or replace the answer (WB allows one edit within 60 days). Answers are moderated before they are published.',
			action: 'Answer a question',
		},
		{
			name: 'Count Unanswered',
			value: 'countUnanswered',
			description: 'Count unanswered questions, in total and for today',
			action: 'Count unanswered questions',
		},
		{
			name: 'Get',
			value: 'get',
			description: 'Get a question by its ID',
			action: 'Get a question',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List questions, answered or not',
			action: 'Get many questions',
		},
		{
			name: 'Mark as Viewed',
			value: 'markViewed',
			description: 'Mark a question as viewed',
			action: 'Mark a question as viewed',
		},
		{
			name: 'Reject',
			value: 'reject',
			description: 'Reject a question: it is hidden from the product page',
			action: 'Reject a question',
		},
	],
	default: 'getAll',
};

export const questionFields: INodeProperties[] = [
	{
		displayName: 'Question ID',
		name: 'questionId',
		type: 'string',
		required: true,
		default: '',
		description: 'ID of the question, as in the "ID" field of Get Many or the trigger',
		displayOptions: show('question', ['get', 'answer', 'reject', 'markViewed']),
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		description: 'Text of the answer',
		displayOptions: show('question', ['answer']),
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 2 },
		required: true,
		default: '',
		description:
			'Reason for the rejection. The WB API requires an answer text even when a question is rejected.',
		displayOptions: show('question', ['reject']),
	},
	{
		displayName: 'Answered',
		name: 'isAnswered',
		type: 'boolean',
		default: false,
		description: 'Whether to list answered questions instead of unanswered ones',
		displayOptions: show('question', ['getAll']),
	},
	returnAllField('question', ['getAll']),
	{
		...limitField('question', ['getAll'], 10000),
		description: 'Max number of results to return. WB returns at most 10 000 questions.',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('question', ['getAll']),
		options: [dateFromField, dateToField, orderField, nmIdField],
	},
];
