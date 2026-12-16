import type { INodeProperties } from 'n8n-workflow';
import { show } from './shared';

export const chatOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['chat'] } },
	options: [
		{
			name: 'Download File',
			value: 'downloadFile',
			description: 'Download a file or an image from a chat message',
			action: 'Download a chat file',
		},
		{
			name: 'Get Events',
			value: 'getEvents',
			description: 'Get new events of all chats: messages of buyers, of the seller and of WB',
			action: 'Get chat events',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			description: 'List many chats with buyers',
			action: 'Get many chats',
		},
		{
			name: 'Send Message',
			value: 'sendMessage',
			description: 'Send a message and files to a buyer',
			action: 'Send a chat message',
		},
	],
	default: 'getAll',
};

export const chatFields: INodeProperties[] = [
	// Get Events
	{
		displayName: 'Next',
		name: 'next',
		type: 'number',
		default: 0,
		description:
			'Where to continue: the "next" value of the previous call (unix time in milliseconds). 0 starts from the beginning.',
		displayOptions: show('chat', ['getEvents']),
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		hint: 'On: read pages until WB has no more events. Off: one page, one request.',
		displayOptions: show('chat', ['getEvents']),
	},

	// Send Message
	{
		displayName: 'Reply Sign',
		name: 'replySign',
		type: 'string',
		required: true,
		default: '',
		description:
			'Signature of the chat ("replySign"), from Get Many or from an event where "isNewChat" is true',
		displayOptions: show('chat', ['sendMessage']),
	},
	{
		displayName: 'Message',
		name: 'message',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		description: 'Text of the message, up to 1000 characters. May be empty if files are sent.',
		displayOptions: show('chat', ['sendMessage']),
	},
	{
		displayName: 'Binary Fields',
		name: 'binaryProperties',
		type: 'string',
		default: '',
		placeholder: 'data, photo',
		description:
			'Comma-separated names of binary fields of the input item to send as files. JPEG, PNG or PDF, up to 5 MB each and 30 MB in total.',
		displayOptions: show('chat', ['sendMessage']),
	},

	// Download File
	{
		displayName: 'Download ID',
		name: 'downloadId',
		type: 'string',
		required: true,
		default: '',
		description: 'The "downloadID" of a file or image in a chat event',
		displayOptions: show('chat', ['downloadFile']),
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field to put the file in',
		displayOptions: show('chat', ['downloadFile']),
	},
];
