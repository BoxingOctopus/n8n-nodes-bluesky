/**
 * Live test against a real Bluesky account: makes a post with a link card,
 * then deletes it. Runs only when BLUESKY_TEST_HANDLE and
 * BLUESKY_TEST_APP_PASSWORD are set; use a throwaway account.
 */
import type { IDataObject, IExecuteFunctions, IHttpRequestOptions, INode } from 'n8n-workflow';
import { BlueskyApi } from '../../../../credentials/BlueskyApi.credentials';
import { Bluesky } from '../../Bluesky.node';

const handle = process.env.BLUESKY_TEST_HANDLE;
const appPassword = process.env.BLUESKY_TEST_APP_PASSWORD;
const serviceUrl = process.env.BLUESKY_TEST_SERVICE_URL || 'https://bsky.social';
const live = handle && appPassword ? describe : describe.skip;

/** Just enough of n8n's request helper, on top of fetch. */
async function httpRequest(req: IHttpRequestOptions): Promise<unknown> {
	const url = new URL(req.url);
	for (const [k, v] of Object.entries(req.qs ?? {})) url.searchParams.set(k, String(v));
	const headers = { ...(req.headers as Record<string, string>) };
	let body: Buffer | string | undefined;
	if (Buffer.isBuffer(req.body)) body = req.body;
	else if (req.body !== undefined) {
		body = JSON.stringify(req.body);
		headers['Content-Type'] ??= 'application/json';
	}
	const res = await fetch(url, { method: req.method ?? 'GET', headers, body });
	const buf = Buffer.from(await res.arrayBuffer());
	if (!res.ok) {
		let data: unknown = buf.toString('utf8');
		try {
			data = JSON.parse(data as string);
		} catch {}
		throw Object.assign(new Error(`HTTP ${res.status}`), {
			response: { status: res.status, data },
		});
	}
	if (req.returnFullResponse) {
		return {
			body: buf,
			headers: Object.fromEntries(res.headers.entries()),
			statusCode: res.status,
		};
	}
	if (req.encoding === 'arraybuffer') return buf;
	const text = buf.toString('utf8');
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

function context(params: IDataObject, credentials: IDataObject): IExecuteFunctions {
	const credential = new BlueskyApi();
	const node: INode = {
		id: '1',
		name: 'Bluesky',
		type: '@boxingoctopus/n8n-nodes-bluesky.bluesky',
		typeVersion: 1,
		position: [0, 0],
		parameters: {},
	};
	return {
		getInputData: () => [{ json: {} }],
		getNode: () => node,
		getCredentials: async () => credentials,
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => false,
		helpers: {
			httpRequest,
			httpRequestWithAuthentication: async (_type: string, req: IHttpRequestOptions) => {
				if (!credentials.accessJwt) {
					Object.assign(
						credentials,
						await credential.preAuthentication.call(
							{ helpers: { httpRequest } } as never,
							credentials as never,
						),
					);
				}
				return httpRequest({
					...req,
					headers: { ...req.headers, Authorization: `Bearer ${credentials.accessJwt}` },
				});
			},
		},
	} as unknown as IExecuteFunctions;
}

live('Bluesky (live)', () => {
	jest.setTimeout(60_000);
	const credentials: IDataObject = { serviceUrl, handle, appPassword };

	it('posts with a link card, then deletes the post', async () => {
		const node = new Bluesky();
		const text = `n8n-nodes-bluesky integration test ${new Date().toISOString()} https://github.com/BoxingOctopus/n8n-nodes-bluesky #n8n`;

		const [[posted]] = await node.execute.call(context({ operation: 'post', text }, credentials));
		expect(posted.json.uri).toMatch(/^at:\/\/did:/);
		expect(posted.json.embed).toBe('app.bsky.embed.external');

		const [[deleted]] = await node.execute.call(
			context({ operation: 'delete', postUri: posted.json.uri }, credentials),
		);
		expect(deleted.json.deleted).toBe(true);
	});
});
