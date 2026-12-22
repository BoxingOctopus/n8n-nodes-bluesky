import type { IDataObject, IExecuteFunctions, IHttpRequestOptions, INode } from 'n8n-workflow';
import { Bluesky, postUrl } from '../Bluesky.node';

const ME = 'did:plc:me';
const NODE: INode = {
	id: '1',
	name: 'Bluesky',
	type: '@boxingoctopus/n8n-nodes-bluesky.bluesky',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

const PNG_1200x630 = (() => {
	const buf = Buffer.alloc(64);
	Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
	buf.write('IHDR', 12, 'ascii');
	buf.writeUInt32BE(1200, 16);
	buf.writeUInt32BE(630, 20);
	return buf;
})();

type Handler = (req: IHttpRequestOptions) => unknown;

interface Harness {
	ctx: IExecuteFunctions;
	authed: jest.Mock;
	plain: jest.Mock;
	created: () => IDataObject;
}

function xrpcError(status: number, error: string, message = error) {
	return Object.assign(new Error(`Request failed with status code ${status}`), {
		response: { status, data: { error, message } },
	});
}

function harness(
	params: IDataObject,
	options: {
		credentials?: IDataObject;
		routes?: Record<string, Handler>;
		web?: Record<string, unknown>;
		binary?: Record<string, { mimeType: string; data: Buffer; fileName?: string }>;
		continueOnFail?: boolean;
	} = {},
): Harness {
	let created: IDataObject = {};
	const routes: Record<string, Handler> = {
		'com.atproto.server.getSession': () => ({ did: ME, handle: 'me.bsky.social' }),
		'com.atproto.identity.resolveHandle': (req) => {
			const handle = String(req.qs?.handle);
			const known: Record<string, string> = {
				'me.bsky.social': ME,
				'friend.bsky.social': 'did:plc:friend',
			};
			if (!known[handle]) throw xrpcError(400, 'InvalidRequest', 'Unable to resolve handle');
			return { did: known[handle] };
		},
		'com.atproto.repo.uploadBlob': (req) => ({
			blob: {
				$type: 'blob',
				ref: { $link: 'bafkblob' },
				mimeType: req.headers?.['Content-Type'],
				size: (req.body as Buffer).length,
			},
		}),
		'com.atproto.repo.createRecord': (req) => {
			created = req.body as IDataObject;
			return { uri: `at://${ME}/app.bsky.feed.post/3kpost`, cid: 'bafypost' };
		},
		'com.atproto.repo.deleteRecord': () => ({}),
		...options.routes,
	};

	const dispatch = (req: IHttpRequestOptions) => {
		const xrpc = /\/xrpc\/([^?]+)/.exec(req.url)?.[1];
		if (xrpc) {
			const handler = routes[xrpc];
			if (!handler) throw new Error(`no route for ${xrpc}`);
			return handler(req);
		}
		if (options.web && req.url in options.web) return options.web[req.url];
		throw new Error(`unexpected fetch ${req.url}`);
	};

	const authed = jest.fn(async (_type: string, req: IHttpRequestOptions) => dispatch(req));
	const plain = jest.fn(async (req: IHttpRequestOptions) => dispatch(req));

	const ctx = {
		getInputData: () => [{ json: {} }],
		getNode: () => NODE,
		getCredentials: async () =>
			options.credentials ?? {
				serviceUrl: 'https://bsky.social',
				handle: 'me.bsky.social',
				appPassword: 'xxxx-xxxx-xxxx-xxxx',
				did: ME,
			},
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => options.continueOnFail ?? false,
		helpers: {
			httpRequestWithAuthentication: authed,
			httpRequest: plain,
			assertBinaryData: (_i: number, name: string) => {
				const b = options.binary?.[name];
				if (!b) throw new Error(`no binary ${name}`);
				return { mimeType: b.mimeType, fileName: b.fileName, data: '' };
			},
			getBinaryDataBuffer: async (_i: number, name: string) => options.binary![name].data,
		},
	} as unknown as IExecuteFunctions;

	return { ctx, authed, plain, created: () => created };
}

const run = (h: Harness) => new Bluesky().execute.call(h.ctx);

describe('Bluesky node: post', () => {
	it('posts text with resolved mentions, tags and a link card', async () => {
		const h = harness(
			{
				operation: 'post',
				text: 'New on the blog @friend.bsky.social https://nerdemporium.blog/p/ #ghost',
				additionalFields: { languages: 'en' },
			},
			{
				web: {
					'https://nerdemporium.blog/p/':
						'<meta property="og:title" content="A Post"><meta property="og:description" content="Desc"><meta property="og:image" content="https://nerdemporium.blog/img.png">',
					'https://nerdemporium.blog/img.png': {
						body: PNG_1200x630,
						headers: { 'content-type': 'image/png' },
					},
				},
			},
		);

		const [[out]] = await run(h);
		const { repo, collection, record } = h.created() as {
			repo: string;
			collection: string;
			record: IDataObject;
		};

		expect(repo).toBe(ME);
		expect(collection).toBe('app.bsky.feed.post');
		expect(record.$type).toBe('app.bsky.feed.post');
		expect(record.langs).toEqual(['en']);
		expect((record.facets as IDataObject[]).map((f) => (f.features as IDataObject[])[0])).toEqual([
			{ $type: 'app.bsky.richtext.facet#mention', did: 'did:plc:friend' },
			{ $type: 'app.bsky.richtext.facet#link', uri: 'https://nerdemporium.blog/p/' },
			{ $type: 'app.bsky.richtext.facet#tag', tag: 'ghost' },
		]);
		expect(record.embed).toMatchObject({
			$type: 'app.bsky.embed.external',
			external: {
				uri: 'https://nerdemporium.blog/p/',
				title: 'A Post',
				description: 'Desc',
				thumb: { mimeType: 'image/png' },
			},
		});
		expect(out.json).toMatchObject({
			uri: `at://${ME}/app.bsky.feed.post/3kpost`,
			url: `https://bsky.app/profile/${ME}/post/3kpost`,
			embed: 'app.bsky.embed.external',
		});
	});

	it('still posts when the link page cannot be fetched', async () => {
		const h = harness({ operation: 'post', text: 'down https://broken.example.com' });
		await run(h);
		expect((h.created().record as IDataObject).embed).toBeUndefined();
	});

	it('skips the link card when turned off', async () => {
		const h = harness({
			operation: 'post',
			text: 'https://nerdemporium.blog/p/',
			additionalFields: { linkPreview: false },
		});
		await run(h);
		expect(h.plain).not.toHaveBeenCalled();
		expect((h.created().record as IDataObject).embed).toBeUndefined();
	});

	it('attaches images with real aspect ratio and alt text', async () => {
		const h = harness(
			{
				operation: 'post',
				text: 'pics',
				images: 'data, data2',
				additionalFields: { altText: 'A cover image\nAnother one' },
			},
			{
				binary: {
					data: { mimeType: 'image/png', data: PNG_1200x630 },
					data2: { mimeType: 'image/png', data: PNG_1200x630 },
				},
			},
		);
		await run(h);
		const embed = (h.created().record as IDataObject).embed as IDataObject;
		expect(embed.$type).toBe('app.bsky.embed.images');
		expect(embed.images).toEqual([
			expect.objectContaining({ alt: 'A cover image', aspectRatio: { width: 1200, height: 630 } }),
			expect.objectContaining({ alt: 'Another one', aspectRatio: { width: 1200, height: 630 } }),
		]);
	});

	it('rejects images over 1 MB with a useful message', async () => {
		const h = harness(
			{ operation: 'post', text: 'big', images: 'data' },
			{ binary: { data: { mimeType: 'image/jpeg', data: Buffer.alloc(1_500_000) } } },
		);
		await expect(run(h)).rejects.toThrow(/1\.50 MB; Bluesky allows up to 1 MB/);
	});

	it('rejects more than 4 images', async () => {
		const h = harness({ operation: 'post', text: 'x', images: 'a,b,c,d,e' });
		await expect(run(h)).rejects.toThrow(/up to 4 images/);
	});

	it('counts graphemes, so 300 emoji is allowed and 301 is not', async () => {
		await expect(
			run(harness({ operation: 'post', text: '🐙'.repeat(300) })),
		).resolves.toBeDefined();
		await expect(run(harness({ operation: 'post', text: '🐙'.repeat(301) }))).rejects.toThrow(
			/301 characters/,
		);
	});

	it('replies with real CIDs and keeps the thread root', async () => {
		const getPosts = jest.fn(() => ({
			posts: [
				{
					uri: 'at://did:plc:friend/app.bsky.feed.post/3kparent',
					cid: 'bafyparent',
					record: {
						reply: {
							root: { uri: 'at://did:plc:op/app.bsky.feed.post/3kroot', cid: 'bafyroot' },
							parent: { uri: 'x', cid: 'y' },
						},
					},
				},
			],
		}));
		const h = harness(
			{
				operation: 'post',
				text: 'agreed',
				additionalFields: {
					replyTo: 'https://bsky.app/profile/friend.bsky.social/post/3kparent',
				},
			},
			{ routes: { 'app.bsky.feed.getPosts': getPosts } },
		);
		await run(h);
		expect(getPosts).toHaveBeenCalledWith(
			expect.objectContaining({
				qs: { uris: 'at://did:plc:friend/app.bsky.feed.post/3kparent' },
				headers: expect.objectContaining({ 'atproto-proxy': 'did:web:api.bsky.app#bsky_appview' }),
			}),
		);
		expect((h.created().record as IDataObject).reply).toEqual({
			root: { uri: 'at://did:plc:op/app.bsky.feed.post/3kroot', cid: 'bafyroot' },
			parent: { uri: 'at://did:plc:friend/app.bsky.feed.post/3kparent', cid: 'bafyparent' },
		});
	});

	it('uses the parent as root when replying to a top-level post', async () => {
		const h = harness(
			{
				operation: 'post',
				text: 'hi',
				additionalFields: { replyTo: 'at://did:plc:friend/app.bsky.feed.post/3ktop' },
			},
			{
				routes: {
					'app.bsky.feed.getPosts': () => ({
						posts: [
							{ uri: 'at://did:plc:friend/app.bsky.feed.post/3ktop', cid: 'bafytop', record: {} },
						],
					}),
				},
			},
		);
		await run(h);
		const ref = { uri: 'at://did:plc:friend/app.bsky.feed.post/3ktop', cid: 'bafytop' };
		expect((h.created().record as IDataObject).reply).toEqual({ root: ref, parent: ref });
	});

	it('quotes a post, combining with images as recordWithMedia', async () => {
		const h = harness(
			{
				operation: 'post',
				text: 'look',
				images: 'data',
				additionalFields: { quote: 'at://did:plc:friend/app.bsky.feed.post/3kq' },
			},
			{
				binary: { data: { mimeType: 'image/png', data: PNG_1200x630 } },
				routes: {
					'app.bsky.feed.getPosts': () => ({
						posts: [
							{ uri: 'at://did:plc:friend/app.bsky.feed.post/3kq', cid: 'bafyq', record: {} },
						],
					}),
				},
			},
		);
		await run(h);
		expect((h.created().record as IDataObject).embed).toMatchObject({
			$type: 'app.bsky.embed.recordWithMedia',
			record: {
				$type: 'app.bsky.embed.record',
				record: { uri: 'at://did:plc:friend/app.bsky.feed.post/3kq', cid: 'bafyq' },
			},
			media: { $type: 'app.bsky.embed.images' },
		});
	});

	it('uses manual facets as given', async () => {
		const facets = [
			{
				index: { byteStart: 0, byteEnd: 4 },
				features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'x' }],
			},
		];
		const h = harness({
			operation: 'post',
			text: 'test https://a.com',
			additionalFields: { facets: JSON.stringify(facets), linkPreview: false },
		});
		await run(h);
		expect((h.created().record as IDataObject).facets).toEqual(facets);
	});
});

describe('Bluesky node: auth and errors', () => {
	it('sends requests through the credential with the expired-token refresh options', async () => {
		const h = harness({ operation: 'post', text: 'hello' });
		await run(h);
		expect(h.authed).toHaveBeenCalledWith(
			'blueskyApi',
			expect.objectContaining({ url: 'https://bsky.social/xrpc/com.atproto.repo.createRecord' }),
			{
				preAuthenticationRetryStatusCode: [400, 401],
				skipPreAuthenticationRetryWhileTokenIsFresh: true,
			},
		);
	});

	it('logs in again once when an older n8n does not refresh an expired token', async () => {
		let first = true;
		const h = harness(
			{ operation: 'post', text: 'hello' },
			{
				routes: {
					'com.atproto.server.createSession': () => ({
						accessJwt: 'fresh.jwt.token',
						did: ME,
						handle: 'me.bsky.social',
					}),
				},
			},
		);
		const original = h.authed.getMockImplementation()!;
		h.authed.mockImplementation(async (type: string, req: IHttpRequestOptions) => {
			if (first) {
				first = false;
				throw xrpcError(400, 'ExpiredToken', 'Token has expired');
			}
			return original(type, req);
		});
		await run(h);
		const createRecordCall = h.plain.mock.calls.find(([req]) =>
			req.url.endsWith('com.atproto.repo.createRecord'),
		);
		expect(createRecordCall?.[0].headers.Authorization).toBe('Bearer fresh.jwt.token');
	});

	it('explains a service URL that points at the website', async () => {
		const h = harness(
			{ operation: 'post', text: 'hello' },
			{ credentials: { serviceUrl: 'https://bsky.app/', handle: 'me', appPassword: 'x' } },
		);
		await expect(run(h)).rejects.toThrow(/is not an account server/);
	});

	it('explains "XRPC Not Supported" from a non-PDS server', async () => {
		const h = harness(
			{ operation: 'post', text: 'hello' },
			{
				routes: {
					'com.atproto.repo.createRecord': () => {
						throw xrpcError(404, 'XRPCNotSupported', 'XRPC Not Supported');
					},
				},
			},
		);
		await expect(run(h)).rejects.toMatchObject({
			description: expect.stringMatching(/probably isn't a PDS/),
		});
	});

	it('returns the error per item when Continue On Fail is on', async () => {
		const h = harness({ operation: 'post', text: '🐙'.repeat(301) }, { continueOnFail: true });
		const [[out]] = await run(h);
		expect(out.json.error).toMatch(/301 characters/);
	});
});

describe('Bluesky node: delete', () => {
	it('deletes your own post from a bsky.app link', async () => {
		const deleteRecord = jest.fn(() => ({}));
		const h = harness(
			{ operation: 'delete', postUri: 'https://bsky.app/profile/me.bsky.social/post/3kgone' },
			{ routes: { 'com.atproto.repo.deleteRecord': deleteRecord } },
		);
		const [[out]] = await run(h);
		expect(deleteRecord).toHaveBeenCalledWith(
			expect.objectContaining({
				body: { repo: ME, collection: 'app.bsky.feed.post', rkey: '3kgone' },
			}),
		);
		expect(out.json).toEqual({ deleted: true, uri: `at://${ME}/app.bsky.feed.post/3kgone` });
	});

	it("refuses to delete someone else's post", async () => {
		const h = harness({
			operation: 'delete',
			postUri: 'https://bsky.app/profile/friend.bsky.social/post/3knope',
		});
		await expect(run(h)).rejects.toThrow(/only delete your own posts/);
	});
});

describe('postUrl', () => {
	it('turns an at:// URI into a bsky.app link', () => {
		expect(postUrl('at://did:plc:abc/app.bsky.feed.post/3k')).toBe(
			'https://bsky.app/profile/did:plc:abc/post/3k',
		);
	});
});
