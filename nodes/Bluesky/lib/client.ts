import type {
	IAdditionalCredentialOptions,
	ICredentialDataDecryptedObject,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { createSession, normalizeServiceUrl } from '../../../credentials/BlueskyApi.credentials';

/** Read-only app.bsky.* queries are proxied by the PDS to Bluesky's AppView. */
const APPVIEW_PROXY = 'did:web:api.bsky.app#bsky_appview';

/**
 * atproto reports an expired token as 400 ExpiredToken, not 401, so ask n8n
 * to refresh on 400 too, but only once the cached token is past its expiry.
 * Older n8n versions ignore these keys; the fallback login in call() covers them.
 */
const REFRESH_OPTIONS = {
	preAuthenticationRetryStatusCode: [400, 401],
	skipPreAuthenticationRetryWhileTokenIsFresh: true,
} as unknown as IAdditionalCredentialOptions;

/** Hosts people commonly paste that are not a PDS and can't log anyone in. */
const NOT_A_PDS = ['bsky.app', 'api.bsky.app', 'public.api.bsky.app'];

export interface XrpcOptions {
	qs?: IDataObject;
	body?: IDataObject | Buffer;
	contentType?: string;
	appView?: boolean;
}

/**
 * Minimal XRPC client on top of n8n's request helpers. Authentication is
 * handled by the credential (preAuthentication + Bearer header). If the cached
 * token is rejected and this n8n version doesn't refresh it on its own, the
 * client logs in again once and retries.
 */
export class BlueskyClient {
	private fallbackJwt?: string;

	private did?: string;

	readonly serviceUrl: string;

	constructor(
		private readonly ctx: IExecuteFunctions,
		private readonly credentials: ICredentialDataDecryptedObject,
	) {
		this.serviceUrl = normalizeServiceUrl(credentials.serviceUrl);
		const host = safeHost(this.serviceUrl);
		if (host && NOT_A_PDS.includes(host)) {
			throw new NodeApiError(
				ctx.getNode(),
				{},
				{
					message: `"${this.serviceUrl}" is not an account server`,
					description:
						"Set the credential's Service URL to https://bsky.social (or your own PDS). bsky.app is the website and api.bsky.app is read-only, so neither can log you in.",
				},
			);
		}
		if (typeof credentials.did === 'string' && credentials.did) this.did = credentials.did;
	}

	async call<T = IDataObject>(
		method: IHttpRequestMethods,
		nsid: string,
		options: XrpcOptions = {},
	): Promise<T> {
		const request: IHttpRequestOptions = {
			method,
			url: `${this.serviceUrl}/xrpc/${nsid}`,
			qs: options.qs,
			body: options.body,
			headers: {
				...(options.contentType ? { 'Content-Type': options.contentType } : {}),
				...(options.appView ? { 'atproto-proxy': APPVIEW_PROXY } : {}),
			},
			json: !Buffer.isBuffer(options.body),
		};

		try {
			if (this.fallbackJwt) return parse<T>(await this.raw(request));
			return parse<T>(
				await this.ctx.helpers.httpRequestWithAuthentication.call(
					this.ctx,
					'blueskyApi',
					request,
					REFRESH_OPTIONS,
				),
			);
		} catch (error) {
			const code = errorCode(error);
			if (!this.fallbackJwt && (code === 'ExpiredToken' || code === 'InvalidToken')) {
				const session = await createSession(this.ctx.helpers, this.credentials).catch((e) => {
					throw this.toNodeError(e);
				});
				this.fallbackJwt = session.accessJwt;
				this.did = session.did;
				try {
					return parse<T>(await this.raw(request));
				} catch (retryError) {
					throw this.toNodeError(retryError);
				}
			}
			throw this.toNodeError(error);
		}
	}

	get node(): INode {
		return this.ctx.getNode();
	}

	/** The logged-in account's DID. */
	async getDid(): Promise<string> {
		if (!this.did) {
			const session = await this.call<{ did: string }>('GET', 'com.atproto.server.getSession');
			this.did = session.did;
		}
		return this.did;
	}

	async resolveHandle(handle: string): Promise<string | undefined> {
		if (handle.startsWith('did:')) return handle;
		try {
			const { did } = await this.call<{ did: string }>(
				'GET',
				'com.atproto.identity.resolveHandle',
				{
					qs: { handle: handle.toLowerCase() },
				},
			);
			return did;
		} catch {
			return undefined;
		}
	}

	async uploadBlob(data: Buffer, mimeType: string): Promise<IDataObject> {
		const { blob } = await this.call<{ blob: IDataObject }>('POST', 'com.atproto.repo.uploadBlob', {
			body: data,
			contentType: mimeType,
		});
		return blob;
	}

	private async raw(request: IHttpRequestOptions): Promise<unknown> {
		return this.ctx.helpers.httpRequest({
			...request,
			headers: { ...request.headers, Authorization: `Bearer ${this.fallbackJwt}` },
		});
	}

	private toNodeError(error: unknown): NodeApiError {
		if (error instanceof NodeApiError) return error;
		const body = errorBody(error);
		const code = body?.error as string | undefined;
		let description = (body?.message as string | undefined) ?? undefined;
		if (code === 'AuthenticationRequired' || code === 'AuthFactorTokenRequired') {
			description =
				'Bluesky rejected the login. Check the handle, and use an app password (Settings → Privacy and security → App passwords), not your account password.';
		} else if (code === 'RateLimitExceeded') {
			description = 'Bluesky is rate-limiting this account. Wait a few minutes and try again.';
		} else if (/XRPC Not Supported|MethodNotImplemented/i.test(String(description ?? code ?? ''))) {
			description = `The server at ${this.serviceUrl} doesn't support this call, so it probably isn't a PDS. Set the credential's Service URL to https://bsky.social or your own PDS.`;
		}
		const nodeError = new NodeApiError(this.ctx.getNode(), (error ?? {}) as JsonObject, {
			message: code ? `Bluesky: ${code}` : undefined,
		});
		// NodeApiError prefers the response's own message; ours is more useful
		if (description) nodeError.description = description;
		return nodeError;
	}
}

function parse<T>(response: unknown): T {
	if (typeof response === 'string') {
		try {
			return JSON.parse(response) as T;
		} catch {
			return response as unknown as T;
		}
	}
	if (Buffer.isBuffer(response)) return parse<T>(response.toString('utf8'));
	return response as T;
}

function errorBody(error: unknown): IDataObject | undefined {
	const e = error as IDataObject & {
		response?: { body?: unknown; data?: unknown };
		cause?: { response?: { data?: unknown } };
		context?: { data?: unknown };
	};
	const candidates = [
		e?.response?.body,
		e?.response?.data,
		e?.cause?.response?.data,
		e?.context?.data,
		e?.error,
	];
	for (const candidate of candidates) {
		const parsed = parse<unknown>(candidate);
		if (parsed && typeof parsed === 'object' && ('error' in parsed || 'message' in parsed)) {
			return parsed as IDataObject;
		}
	}
	return undefined;
}

function errorCode(error: unknown): string | undefined {
	return errorBody(error)?.error as string | undefined;
}

function safeHost(url: string): string | undefined {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return undefined;
	}
}
