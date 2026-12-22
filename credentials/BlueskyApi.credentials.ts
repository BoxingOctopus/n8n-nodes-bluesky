import type {
	IAuthenticateGeneric,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IDataObject,
	IHttpRequestHelper,
	INodeProperties,
} from 'n8n-workflow';

export const DEFAULT_SERVICE_URL = 'https://bsky.social';

/** Strip trailing slashes and a stray /xrpc so the URL is a bare service origin. */
export function normalizeServiceUrl(url: unknown): string {
	const raw = typeof url === 'string' && url.trim() ? url.trim() : DEFAULT_SERVICE_URL;
	return raw.replace(/\/+$/, '').replace(/\/xrpc$/, '');
}

/** Handles are case-insensitive and are often pasted with a leading @. */
export function normalizeIdentifier(handle: unknown): string {
	return String(handle ?? '')
		.trim()
		.replace(/^@/, '');
}

/** Seconds-since-epoch `exp` claim of a JWT, as epoch milliseconds. */
export function jwtExpiryMs(jwt: string): number | undefined {
	try {
		const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
		return typeof payload.exp === 'number' ? payload.exp * 1000 : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Log in with com.atproto.server.createSession. Shared by the credential's
 * preAuthentication hook and the node's fallback re-login.
 */
export async function createSession(
	helpers: IHttpRequestHelper['helpers'],
	credentials: ICredentialDataDecryptedObject,
): Promise<{ accessJwt: string; did: string; handle: string }> {
	const response = (await helpers.httpRequest({
		method: 'POST',
		url: `${normalizeServiceUrl(credentials.serviceUrl)}/xrpc/com.atproto.server.createSession`,
		body: {
			identifier: normalizeIdentifier(credentials.handle),
			password: String(credentials.appPassword ?? '').trim(),
		},
		json: true,
	})) as IDataObject;
	return {
		accessJwt: response.accessJwt as string,
		did: response.did as string,
		handle: response.handle as string,
	};
}

export class BlueskyApi implements ICredentialType {
	name = 'blueskyApi';

	displayName = 'Bluesky API';

	// eslint-disable-next-line n8n-nodes-base/cred-class-field-documentation-url-miscased
	documentationUrl = 'https://github.com/BoxingOctopus/n8n-nodes-bluesky#credentials';

	icon = 'file:bluesky.svg' as const;

	properties: INodeProperties[] = [
		{
			displayName: 'Service URL',
			name: 'serviceUrl',
			type: 'string',
			default: DEFAULT_SERVICE_URL,
			description:
				'Your PDS (account server). Leave as https://bsky.social for any account made on Bluesky. Not bsky.app, which is the website.',
		},
		{
			displayName: 'Handle',
			name: 'handle',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'yourname.bsky.social',
			description: 'Your handle (without the @) or your DID',
		},
		{
			displayName: 'App Password',
			name: 'appPassword',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'An app password from Bluesky → Settings → Privacy and security → App passwords. Not your account password.',
		},
		{
			displayName: 'Access Token',
			name: 'accessJwt',
			type: 'hidden',
			typeOptions: { expirable: true, password: true },
			default: '',
		},
		{
			displayName: 'DID',
			name: 'did',
			type: 'hidden',
			default: '',
		},
	];

	/**
	 * n8n runs this when there is no token yet, and again when a request fails
	 * because the token expired. The session is cached on the credential, so
	 * workflows don't hit Bluesky's createSession rate limit.
	 */
	async preAuthentication(this: IHttpRequestHelper, credentials: ICredentialDataDecryptedObject) {
		const session = await createSession(this.helpers, credentials);
		const expiresAt = jwtExpiryMs(session.accessJwt);
		return {
			accessJwt: session.accessJwt,
			did: session.did,
			...(expiresAt ? { n8n_expires_at: expiresAt } : {}),
		};
	}

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.accessJwt}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{($credentials.serviceUrl || "https://bsky.social").replace(/\\/+$/, "")}}',
			url: '/xrpc/com.atproto.server.getSession',
			method: 'GET',
		},
	};
}
