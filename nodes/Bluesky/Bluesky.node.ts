import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { BskyAgent } from '@atproto/api';

export class Bluesky implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bluesky',
		name: 'bluesky',
		icon: 'file:bluesky.png',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Post to Bluesky (ATProto)',
		defaults: {
			name: 'Bluesky',
		},
		inputs: ['main'],
		outputs: ['main'],
		credentials: [
			{
				name: 'blueskyApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Post',
						value: 'post',
						description: 'Create a new post (skeet)',
						action: 'Create a new post',
					},
				],
				default: 'post',
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: {
					rows: 4,
				},
				default: '',
				required: true,
				displayOptions: {
					show: {
						operation: ['post'],
					},
				},
				description: 'The text content of the post',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: {
					show: {
						operation: ['post'],
					},
				},
				options: [
					{
						displayName: 'Reply To',
						name: 'replyTo',
						type: 'string',
						default: '',
						description: 'URI of the post to reply to (optional)',
					},
					{
						displayName: 'Facets',
						name: 'facets',
						type: 'string',
						default: '',
						description: 'JSON array of facets for rich text (optional)',
					},
				],
			},
		],
	};

	// eslint-disable-next-line no-unused-vars
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const operation = this.getNodeParameter('operation', 0) as string;

		// Get credentials
		const credentials = await this.getCredentials('blueskyApi');
		const serviceUrl = (credentials.serviceUrl as string) || 'https://bsky.social';
		const handle = credentials.handle as string;
		const appPassword = credentials.appPassword as string;

		// Create Bluesky agent
		const agent = new BskyAgent({ service: serviceUrl });

		// Authenticate
		await agent.login({
			identifier: handle,
			password: appPassword,
		});

		for (let i = 0; i < items.length; i++) {
			try {
				if (operation === 'post') {
					const text = this.getNodeParameter('text', i) as string;
					const additionalFields = this.getNodeParameter('additionalFields', i) as {
						replyTo?: string;
						facets?: string;
					};

					const postData: any = {
						text,
					};

					// Handle reply
					if (additionalFields.replyTo) {
						// Parse the reply URI to get the post details
						const replyUri = additionalFields.replyTo;
						// For now, we'll need the full reply context
						// This is simplified - in production you'd fetch the post first
						postData.reply = {
							root: { uri: replyUri, cid: '' },
							parent: { uri: replyUri, cid: '' },
						};
					}

					// Handle facets (rich text)
					if (additionalFields.facets) {
						try {
							postData.facets = JSON.parse(additionalFields.facets);
						} catch (e) {
							throw new Error('Invalid facets JSON format');
						}
					}

					const response = await agent.post(postData);

					returnData.push({
						json: {
							uri: response.uri,
							cid: response.cid,
							text: postData.text,
							createdAt: new Date().toISOString(),
						},
						pairedItem: { item: i },
					});
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: {
							error: error instanceof Error ? error.message : String(error),
						},
						pairedItem: { item: i },
					});
					continue;
				}
				throw error;
			}
		}

		return [returnData];
	}
}
