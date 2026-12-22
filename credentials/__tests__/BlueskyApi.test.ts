import type { IHttpRequestHelper } from 'n8n-workflow';
import {
	BlueskyApi,
	jwtExpiryMs,
	normalizeIdentifier,
	normalizeServiceUrl,
} from '../BlueskyApi.credentials';

const jwt = (payload: object) =>
	['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'sig'].join('.');

describe('BlueskyApi credential', () => {
	const credential = new BlueskyApi();

	it('logs in during preAuthentication and caches the token with its expiry', async () => {
		const httpRequest = jest.fn(async () => ({
			accessJwt: jwt({ exp: 1_800_000_000 }),
			did: 'did:plc:me',
			handle: 'me.bsky.social',
		}));
		const result = await credential.preAuthentication.call(
			{ helpers: { httpRequest } } as unknown as IHttpRequestHelper,
			{ serviceUrl: 'https://bsky.social/', handle: ' @Me.bsky.social ', appPassword: ' abcd ' },
		);
		expect(httpRequest).toHaveBeenCalledWith({
			method: 'POST',
			url: 'https://bsky.social/xrpc/com.atproto.server.createSession',
			body: { identifier: 'Me.bsky.social', password: 'abcd' },
			json: true,
		});
		expect(result).toEqual({
			accessJwt: jwt({ exp: 1_800_000_000 }),
			did: 'did:plc:me',
			n8n_expires_at: 1_800_000_000_000,
		});
	});

	it('marks the token as expirable so n8n refreshes it', () => {
		const token = credential.properties.find((p) => p.name === 'accessJwt');
		expect(token?.type).toBe('hidden');
		expect(token?.typeOptions?.expirable).toBe(true);
	});

	it('sends the token as a Bearer header', () => {
		expect(credential.authenticate.properties.headers).toEqual({
			Authorization: '=Bearer {{$credentials.accessJwt}}',
		});
	});

	it('tests the credential with getSession', () => {
		expect(credential.test.request.url).toBe('/xrpc/com.atproto.server.getSession');
	});
});

describe('helpers', () => {
	it('normalizes service URLs', () => {
		expect(normalizeServiceUrl('https://bsky.social/')).toBe('https://bsky.social');
		expect(normalizeServiceUrl('https://pds.example.com/xrpc')).toBe('https://pds.example.com');
		expect(normalizeServiceUrl('')).toBe('https://bsky.social');
		expect(normalizeServiceUrl(undefined)).toBe('https://bsky.social');
	});

	it('normalizes handles', () => {
		expect(normalizeIdentifier('  @ryan.bsky.social ')).toBe('ryan.bsky.social');
	});

	it('reads JWT expiry', () => {
		expect(jwtExpiryMs(jwt({ exp: 100 }))).toBe(100_000);
		expect(jwtExpiryMs('garbage')).toBeUndefined();
	});
});
