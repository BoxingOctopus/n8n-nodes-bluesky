import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { BlueskyClient } from './lib/client';
import { getImageSize } from './lib/image';
import { buildLinkCard, MAX_IMAGE_BYTES } from './lib/linkcard';
import {
	detectFacets,
	type Facet,
	firstLink,
	graphemeLength,
	MAX_POST_GRAPHEMES,
	resolveMentions,
} from './lib/richtext';

const MAX_IMAGES = 4;

interface PostRef {
	uri: string;
	cid: string;
	root?: { uri: string; cid: string };
}

export class Bluesky implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Bluesky',
		name: 'bluesky',
		icon: 'file:bluesky.svg',
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Post to Bluesky (AT Protocol)',
		defaults: { name: 'Bluesky' },
		usableAsTool: true,
		// plain strings load on every n8n version; NodeConnectionTypes needs a recent one
		inputs: ['main'] as INodeTypeDescription['inputs'],
		outputs: ['main'] as INodeTypeDescription['outputs'],
		credentials: [{ name: 'blueskyApi', required: true }],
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
						description: 'Create a new post',
						action: 'Create a post',
					},
					{
						name: 'Delete',
						value: 'delete',
						description: 'Delete one of your posts',
						action: 'Delete a post',
					},
				],
				default: 'post',
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: { show: { operation: ['post'] } },
				description: 'The text of the post, up to 300 characters',
			},
			{
				displayName: 'Images',
				name: 'images',
				type: 'string',
				default: '',
				placeholder: 'data, data2',
				displayOptions: { show: { operation: ['post'] } },
				description:
					'Comma-separated names of binary properties holding images to attach (up to 4, each under 1 MB)',
			},
			{
				displayName: 'Post',
				name: 'postUri',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'https://bsky.app/profile/you.bsky.social/post/3k...',
				displayOptions: { show: { operation: ['delete'] } },
				description: 'The post to delete, as a bsky.app link or an at:// URI',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { operation: ['post'] } },
				options: [
					{
						displayName: 'Alt Text',
						name: 'altText',
						type: 'string',
						typeOptions: { rows: 2 },
						default: '',
						description:
							'Image descriptions for screen readers, one line per image in the same order as Images',
					},
					{
						displayName: 'Disable Auto-Parse',
						name: 'disableAutoParse',
						type: 'boolean',
						default: false,
						description:
							'Whether to skip detecting links, mentions and hashtags. Use with Facets to supply your own.',
					},
					{
						displayName: 'Facets',
						name: 'facets',
						type: 'json',
						default: '',
						description:
							'JSON array of app.bsky.richtext.facet objects. Replaces the automatically detected ones.',
					},
					{
						displayName: 'Languages',
						name: 'languages',
						type: 'string',
						default: '',
						placeholder: 'en, fr',
						description: 'Comma-separated language codes for the post',
					},
					{
						displayName: 'Link Preview',
						name: 'linkPreview',
						type: 'boolean',
						default: true,
						description:
							'Whether to add a preview card for the first link in the text. Skipped when the post has images or quotes a post.',
					},
					{
						displayName: 'Link Preview URL',
						name: 'linkPreviewUrl',
						type: 'string',
						default: '',
						description: 'Use this URL for the preview card instead of the first link in the text',
					},
					{
						displayName: 'Quote Post',
						name: 'quote',
						type: 'string',
						default: '',
						placeholder: 'https://bsky.app/profile/someone.bsky.social/post/3k...',
						description: 'A post to quote, as a bsky.app link or an at:// URI',
					},
					{
						displayName: 'Reply To',
						name: 'replyTo',
						type: 'string',
						default: '',
						placeholder: 'https://bsky.app/profile/someone.bsky.social/post/3k...',
						description: 'The post to reply to, as a bsky.app link or an at:// URI',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const credentials = await this.getCredentials('blueskyApi');
		const client = new BlueskyClient(this, credentials);

		for (let i = 0; i < items.length; i++) {
			try {
				const operation = this.getNodeParameter('operation', i) as string;
				const json =
					operation === 'delete'
						? await deletePost.call(this, client, i)
						: await createPost.call(this, client, i);
				returnData.push({ json, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: error instanceof Error ? error.message : String(error) },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeOperationError || (error as { node?: unknown })?.node) {
					throw error;
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

async function createPost(
	this: IExecuteFunctions,
	client: BlueskyClient,
	i: number,
): Promise<IDataObject> {
	const text = this.getNodeParameter('text', i) as string;
	const imagesParam = (this.getNodeParameter('images', i, '') as string) ?? '';
	const fields = this.getNodeParameter('additionalFields', i, {}) as {
		altText?: string;
		disableAutoParse?: boolean;
		facets?: string | IDataObject[];
		languages?: string;
		linkPreview?: boolean;
		linkPreviewUrl?: string;
		quote?: string;
		replyTo?: string;
	};

	const length = graphemeLength(text);
	if (length > MAX_POST_GRAPHEMES) {
		throw new NodeOperationError(
			this.getNode(),
			`Post is ${length} characters; Bluesky allows ${MAX_POST_GRAPHEMES}`,
			{ itemIndex: i },
		);
	}

	// Facets: manual ones win; otherwise detect and resolve mentions
	let facets: Facet[] = [];
	if (fields.facets !== undefined && fields.facets !== '') {
		const parsed = typeof fields.facets === 'string' ? safeJson(fields.facets) : fields.facets;
		if (!Array.isArray(parsed)) {
			throw new NodeOperationError(this.getNode(), 'Facets must be a JSON array', {
				itemIndex: i,
			});
		}
		facets = parsed as unknown as Facet[];
	} else if (!fields.disableAutoParse) {
		facets = await resolveMentions(detectFacets(text), (handle) => client.resolveHandle(handle));
	}

	const record: IDataObject = {
		$type: 'app.bsky.feed.post',
		text,
		createdAt: new Date().toISOString(),
	};
	if (facets.length) record.facets = facets as unknown as IDataObject[];

	const langs = splitList(fields.languages);
	if (langs.length) record.langs = langs.slice(0, 3);

	if (fields.replyTo) {
		const parent = await resolvePost(client, fields.replyTo);
		record.reply = {
			root: parent.root ?? { uri: parent.uri, cid: parent.cid },
			parent: { uri: parent.uri, cid: parent.cid },
		};
	}

	// Embeds: images and/or a quote; otherwise a link card
	const images = await uploadImages.call(this, client, i, imagesParam, fields.altText);
	const quote = fields.quote ? await resolvePost(client, fields.quote) : undefined;
	const quoteRecord = quote ? { uri: quote.uri, cid: quote.cid } : undefined;

	if (images && quoteRecord) {
		record.embed = {
			$type: 'app.bsky.embed.recordWithMedia',
			record: { $type: 'app.bsky.embed.record', record: quoteRecord },
			media: images,
		};
	} else if (images) {
		record.embed = images;
	} else if (quoteRecord) {
		record.embed = { $type: 'app.bsky.embed.record', record: quoteRecord };
	} else if (fields.linkPreview !== false) {
		const url = fields.linkPreviewUrl?.trim() || firstLink(facets);
		if (url) {
			const card = await buildLinkCard(this, client, url);
			if (card) record.embed = card;
		}
	}

	const repo = await client.getDid();
	const response = await client.call<{ uri: string; cid: string }>(
		'POST',
		'com.atproto.repo.createRecord',
		{ body: { repo, collection: 'app.bsky.feed.post', record } },
	);

	return {
		uri: response.uri,
		cid: response.cid,
		url: postUrl(response.uri),
		text,
		facets: record.facets,
		embed: record.embed ? (record.embed as IDataObject).$type : undefined,
		createdAt: record.createdAt,
	};
}

async function deletePost(
	this: IExecuteFunctions,
	client: BlueskyClient,
	i: number,
): Promise<IDataObject> {
	const input = this.getNodeParameter('postUri', i) as string;
	const uri = await toAtUri(client, input);
	const [, , authority, collection, rkey] = uri.split('/');
	const repo = await client.getDid();
	if (authority !== repo) {
		throw new NodeOperationError(this.getNode(), 'You can only delete your own posts', {
			itemIndex: i,
		});
	}
	await client.call('POST', 'com.atproto.repo.deleteRecord', {
		body: { repo, collection, rkey },
	});
	return { deleted: true, uri };
}

async function uploadImages(
	this: IExecuteFunctions,
	client: BlueskyClient,
	i: number,
	imagesParam: string,
	altText: string | undefined,
): Promise<IDataObject | undefined> {
	const names = splitList(imagesParam);
	if (!names.length) return undefined;
	if (names.length > MAX_IMAGES) {
		throw new NodeOperationError(this.getNode(), `Bluesky allows up to ${MAX_IMAGES} images`, {
			itemIndex: i,
		});
	}
	const alts = (altText ?? '').split(/\r?\n/);
	const images: IDataObject[] = [];

	for (const [n, name] of names.entries()) {
		const binary = this.helpers.assertBinaryData(i, name);
		const mimeType = binary.mimeType || 'image/jpeg';
		if (!mimeType.startsWith('image/')) {
			throw new NodeOperationError(
				this.getNode(),
				`Binary property "${name}" is ${mimeType}, not an image`,
				{ itemIndex: i },
			);
		}
		const data = await this.helpers.getBinaryDataBuffer(i, name);
		if (data.length > MAX_IMAGE_BYTES) {
			throw new NodeOperationError(
				this.getNode(),
				`Image "${name}" is ${(data.length / 1_000_000).toFixed(2)} MB; Bluesky allows up to 1 MB`,
				{
					itemIndex: i,
					description: 'Resize or recompress it first, e.g. with the Edit Image node.',
				},
			);
		}
		const blob = await client.uploadBlob(data, mimeType);
		const size = getImageSize(data);
		images.push({
			image: blob,
			alt: (alts[n] ?? '').trim(),
			...(size ? { aspectRatio: size } : {}),
		});
	}

	return { $type: 'app.bsky.embed.images', images };
}

/** Look up a post's uri, cid and thread root, for replies and quotes. */
async function resolvePost(client: BlueskyClient, input: string): Promise<PostRef> {
	const uri = await toAtUri(client, input);
	const { posts } = await client.call<{
		posts: Array<{ uri: string; cid: string; record: IDataObject }>;
	}>('GET', 'app.bsky.feed.getPosts', { qs: { uris: uri }, appView: true });
	const post = posts?.[0];
	if (!post) throw new NodeOperationError(client.node, `Post not found: ${input}`);
	const reply = post.record?.reply as { root?: { uri: string; cid: string } } | undefined;
	return { uri: post.uri, cid: post.cid, root: reply?.root };
}

/** Accept a bsky.app post link or an at:// URI, and return an at:// URI with a DID. */
export async function toAtUri(client: BlueskyClient, input: string): Promise<string> {
	const value = input.trim();
	const web = /^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/]+)\/post\/([^/?#]+)/i.exec(value);
	let authority: string;
	let collection = 'app.bsky.feed.post';
	let rkey: string;
	if (web) {
		[, authority, rkey] = web;
	} else {
		const at = /^at:\/\/([^/]+)\/([^/]+)\/([^/?#]+)$/.exec(value);
		if (!at) {
			throw new NodeOperationError(client.node, `Not a Bluesky post link or at:// URI: ${input}`);
		}
		[, authority, collection, rkey] = at;
	}
	const did = await client.resolveHandle(decodeURIComponent(authority));
	if (!did) throw new NodeOperationError(client.node, `Couldn't resolve the handle "${authority}"`);
	return `at://${did}/${collection}/${rkey}`;
}

export function postUrl(atUri: string): string {
	const [, , did, , rkey] = atUri.split('/');
	return `https://bsky.app/profile/${did}/post/${rkey}`;
}

function splitList(value: string | undefined): string[] {
	return (value ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
}

function safeJson(value: string): unknown {
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}
