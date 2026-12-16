import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';

export type OperationHandler = (
	ctx: IExecuteFunctions,
	itemIndex: number,
) => Promise<INodeExecutionData[]>;

/** Wrap a result as an output item paired with the input item it came from. */
export function toItem(json: IDataObject, itemIndex: number): INodeExecutionData {
	return { json, pairedItem: { item: itemIndex } };
}

export function toItems(list: IDataObject[], itemIndex: number): INodeExecutionData[] {
	return list.map((json) => toItem(json, itemIndex));
}
