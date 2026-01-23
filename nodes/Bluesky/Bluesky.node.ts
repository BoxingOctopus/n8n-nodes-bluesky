import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { BskyAgent, RichText } from '@atproto/api';

export class Bluesky implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bluesky',
		name: 'bluesky',
		icon: 'file:bluesky.svg',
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
				description: 'The text content of the post (max 300 characters)',
			},
			{
				displayName: 'Images',
				name: 'images',
				type: 'string',
				default: '',
				displayOptions: {
					show: {
						operation: ['post'],
					},
				},
				description:
					'Comma-separated list of binary property names that contain the images to upload. Maximum 4 images.',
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
						description:
							'JSON array of facets for rich text (optional). If not provided, links and mentions will be automatically detected and parsed.',
					},
					{
						displayName: 'Disable Auto-Parse',
						name: 'disableAutoParse',
						type: 'boolean',
						default: false,
						description:
							'Disable automatic parsing of links and mentions. Use this if you want to provide manual facets only.',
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
		if (!credentials) {
			throw new Error('Bluesky credentials are required');
		}

		const serviceUrl = (credentials.serviceUrl as string) || 'https://bsky.social';
		let handle = (credentials.handle as string) || '';
		let appPassword = (credentials.appPassword as string) || '';

		// Trim whitespace and validate
		handle = handle.trim();
		appPassword = appPassword.trim();

		// Remove @ prefix if present (some users might add it)
		if (handle.startsWith('@')) {
			handle = handle.substring(1);
		}

		if (!handle) {
			throw new Error('Bluesky handle is required');
		}
		if (!appPassword) {
			throw new Error('Bluesky app password is required');
		}

		// Create Bluesky agent
		const agent = new BskyAgent({ service: serviceUrl });

		// Authenticate
		try {
			await agent.login({
				identifier: handle,
				password: appPassword,
			});
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : String(error);
			if (errorMessage.includes('Invalid identifier') || errorMessage.includes('password')) {
				throw new Error(
					`Bluesky authentication failed: Invalid identifier or password. Please verify:\n` +
						`- Your handle is correct: ${handle}\n` +
						`- You're using an App Password (not your regular password)\n` +
						`- Generate an App Password at: https://bsky.app/settings/app-passwords`,
				);
			}
			throw new Error(`Bluesky authentication failed: ${errorMessage}`);
		}

		for (let i = 0; i < items.length; i++) {
			try {
				if (operation === 'post') {
					const text = this.getNodeParameter('text', i) as string;
					const imagesParam = this.getNodeParameter('images', i) as string;
					const additionalFields = this.getNodeParameter('additionalFields', i) as {
						replyTo?: string;
						facets?: string;
						disableAutoParse?: boolean;
					};

					// Validate text length (Bluesky has a 300 character limit)
					if (text.length > 300) {
						throw new Error(
							`Post text exceeds Bluesky's 300 character limit. Current length: ${text.length} characters. Please shorten your post.`,
						);
					}

					// Use RichText API to automatically parse links and mentions
					let postText = text;
					let facets: any[] | undefined;

					if (!additionalFields.disableAutoParse && !additionalFields.facets) {
						// Auto-parse links and mentions using RichText API
						const rt = new RichText({ text });
						await rt.detectFacets(agent);
						postText = rt.text;
						facets = rt.facets;
					}

					// Validate final text length after RichText processing
					if (postText.length > 300) {
						throw new Error(
							`Post text exceeds Bluesky's 300 character limit after processing. Current length: ${postText.length} characters. Please shorten your post.`,
						);
					}

					const postData: any = {
						text: postText,
						facets: facets,
					};

					// Handle images
					if (imagesParam) {
						const imagePropertyNames = imagesParam
							.split(',')
							.map((name) => name.trim())
							.filter((name) => name.length > 0);

						if (imagePropertyNames.length > 4) {
							throw new Error('Bluesky supports a maximum of 4 images per post');
						}

						if (imagePropertyNames.length > 0) {
							const uploadedImages: any[] = [];

							for (const propertyName of imagePropertyNames) {
								// Check if binary data exists
								const item = items[i];
								if (!item.binary || !item.binary[propertyName]) {
									throw new Error(`Binary data property "${propertyName}" not found`);
								}

								const binaryData = item.binary[propertyName];
								
								// Read the image data as buffer
								const dataBuffer = await this.helpers.getBinaryDataBuffer(i, propertyName);
								
								// Determine MIME type
								const mimeType = binaryData.mimeType || 'image/jpeg';
								
								// Convert buffer to Uint8Array for uploadBlob
								const uint8Array = new Uint8Array(dataBuffer);

								// Upload the image
								const uploadResponse = await agent.uploadBlob(uint8Array, {
									encoding: mimeType,
								});

								// Get image dimensions (default values - Bluesky will handle actual dimensions)
								// In a production environment, you might want to read actual image metadata
								const width = 2000;
								const height = 2000;

								uploadedImages.push({
									image: uploadResponse.data.blob,
									alt: binaryData.fileName || 'Image',
									aspectRatio: {
										width,
										height,
									},
								});
							}

							// Add embed with images
							if (uploadedImages.length === 1) {
								postData.embed = {
									$type: 'app.bsky.embed.images',
									images: uploadedImages,
								};
							} else if (uploadedImages.length > 1) {
								postData.embed = {
									$type: 'app.bsky.embed.images',
									images: uploadedImages,
								};
							}
						}
					}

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

					// Handle manual facets (overrides auto-parsed facets if provided)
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
							text: postText,
							facets: postData.facets,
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
