import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { chatFields, chatOperations } from './descriptions/chat';
import { feedbackFields, feedbackOperations } from './descriptions/feedback';
import {
	financeFields,
	financeOperations,
	orderFields,
	orderOperations,
} from './descriptions/order';
import { priceFields, priceOperations } from './descriptions/price';
import { productFields, productOperations } from './descriptions/product';
import { questionFields, questionOperations } from './descriptions/question';
import {
	stockFields,
	stockOperations,
	warehouseFields,
	warehouseOperations,
} from './descriptions/stock';
import * as chat from './operations/chat';
import * as feedback from './operations/feedback';
import * as order from './operations/order';
import * as price from './operations/price';
import * as product from './operations/product';
import * as question from './operations/question';
import * as stock from './operations/stock';
import type { OperationHandler } from './operations/types';

const operations: Record<string, OperationHandler> = {
	'chat.downloadFile': chat.downloadFile,
	'chat.getAll': chat.getAll,
	'chat.getEvents': chat.getEvents,
	'chat.sendMessage': chat.sendMessage,
	'feedback.answer': feedback.answer,
	'feedback.countUnanswered': feedback.countUnanswered,
	'feedback.editAnswer': feedback.editAnswer,
	'feedback.get': feedback.get,
	'feedback.getAll': feedback.getAll,
	'feedback.getArchived': feedback.getArchived,
	'finance.getBalance': order.getBalance,
	'order.getAll': order.getAll,
	'order.getNew': order.getNew,
	'order.getStatuses': order.getStatuses,
	'price.getAll': price.getAll,
	'price.getUploadStatus': price.getUploadStatus,
	'price.update': price.update,
	'product.get': product.get,
	'product.getAll': product.getAll,
	'question.answer': question.answer,
	'question.countUnanswered': question.countUnanswered,
	'question.get': question.get,
	'question.getAll': question.getAll,
	'question.markViewed': question.markViewed,
	'question.reject': question.reject,
	'stock.delete': stock.remove,
	'stock.get': stock.get,
	'stock.update': stock.update,
	'warehouse.getAll': stock.getWarehouses,
};

export class Wildberries implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wildberries',
		name: 'wildberries',
		icon: { light: 'file:../../icons/wildberries.svg', dark: 'file:../../icons/wildberries.svg' },
		group: ['transform'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Answer feedbacks and questions, chat with buyers and manage products, prices, stocks and FBS orders on Wildberries',
		defaults: { name: 'Wildberries' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'wildberriesApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Chat', value: 'chat' },
					{ name: 'Feedback', value: 'feedback' },
					{ name: 'Finance', value: 'finance' },
					{ name: 'Order (FBS)', value: 'order' },
					{ name: 'Price', value: 'price' },
					{ name: 'Product', value: 'product' },
					{ name: 'Question', value: 'question' },
					{ name: 'Stock', value: 'stock' },
					{ name: 'Warehouse', value: 'warehouse' },
				],
				default: 'feedback',
			},
			feedbackOperations,
			...feedbackFields,
			questionOperations,
			...questionFields,
			chatOperations,
			...chatFields,
			productOperations,
			...productFields,
			priceOperations,
			...priceFields,
			warehouseOperations,
			...warehouseFields,
			stockOperations,
			...stockFields,
			orderOperations,
			...orderFields,
			financeOperations,
			...financeFields,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const handler = operations[`${resource}.${operation}`];
		if (!handler) {
			throw new NodeOperationError(
				this.getNode(),
				`Unsupported operation: ${resource}.${operation}`,
			);
		}

		const returnData: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				returnData.push(...(await handler(this, i)));
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				const known = error instanceof NodeApiError || error instanceof NodeOperationError;
				const wrapped = known
					? (error as NodeApiError | NodeOperationError)
					: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				if (wrapped.context.itemIndex === undefined) wrapped.context.itemIndex = i;
				throw wrapped;
			}
		}
		return [returnData];
	}
}
