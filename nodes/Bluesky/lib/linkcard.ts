import type { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import type { BlueskyClient } from './client';
import { truncateGraphemes } from './richtext';

/** Bluesky's lexicon limit for embed thumbnails and post images. */
export const MAX_IMAGE_BYTES = 1_000_000;

const MAX_HTML_BYTES = 2_000_000;

/** Response size cap. Newer n8n versions honour it; older ones ignore the key. */
function sizeLimit(bytes: number): Partial<IHttpRequestOptions> {
	return { maxResponseBodyBytes: bytes } as Partial<IHttpRequestOptions>;
}

export interface PageMeta {
	title?: string;
	description?: string;
	image?: string;
}

/** Pull Open Graph / Twitter card / <title> metadata out of an HTML page. */
export function parsePageMeta(html: string, pageUrl: string): PageMeta {
	const head = html.slice(0, 200_000);
	const meta = (names: string[]): string | undefined => {
		for (const name of names) {
			const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			const patterns = [
				new RegExp(
					`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']*)["']`,
					'i',
				),
				new RegExp(
					`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${escaped}["']`,
					'i',
				),
			];
			for (const re of patterns) {
				const value = re.exec(head)?.[1];
				if (value?.trim()) return decodeEntities(value.trim());
			}
		}
		return undefined;
	};

	const title =
		meta(['og:title', 'twitter:title']) ??
		(/<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1]
			? decodeEntities(/<title[^>]*>([^<]*)<\/title>/i.exec(head)![1].trim())
			: undefined);
	const description = meta(['og:description', 'twitter:description', 'description']);
	let image = meta(['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']);
	if (image) {
		try {
			image = new URL(image, pageUrl).toString();
		} catch {
			image = undefined;
		}
	}
	return { title, description, image };
}

function decodeEntities(text: string): string {
	return text
		.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
		.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&');
}

/**
 * Build an app.bsky.embed.external card for a URL: fetch the page, read its
 * metadata and upload the preview image as the thumbnail. Returns undefined if
 * the page can't be read; a missing card should never stop the post.
 */
export async function buildLinkCard(
	ctx: IExecuteFunctions,
	client: BlueskyClient,
	url: string,
): Promise<IDataObject | undefined> {
	let html: string;
	try {
		const response = await ctx.helpers.httpRequest({
			method: 'GET',
			url,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (compatible; n8n-nodes-bluesky; +https://github.com/BoxingOctopus/n8n-nodes-bluesky)',
				Accept: 'text/html,application/xhtml+xml',
			},
			encoding: 'text',
			json: false,
			timeout: 10_000,
			...sizeLimit(MAX_HTML_BYTES),
		});
		html = Buffer.isBuffer(response) ? response.toString('utf8') : String(response ?? '');
	} catch {
		return undefined;
	}

	const meta = parsePageMeta(html, url);
	const external: IDataObject = {
		uri: url,
		title: truncateGraphemes(meta.title ?? url, 300),
		description: truncateGraphemes(meta.description ?? '', 1000),
	};

	if (meta.image) {
		try {
			const image = (await ctx.helpers.httpRequest({
				method: 'GET',
				url: meta.image,
				encoding: 'arraybuffer',
				json: false,
				timeout: 10_000,
				...sizeLimit(MAX_IMAGE_BYTES),
				returnFullResponse: true,
			})) as { body: ArrayBuffer | Buffer; headers: IDataObject };
			const data = Buffer.from(image.body as ArrayBuffer);
			const mimeType = String(image.headers?.['content-type'] ?? 'image/jpeg').split(';')[0];
			if (data.length <= MAX_IMAGE_BYTES && mimeType.startsWith('image/')) {
				external.thumb = await client.uploadBlob(data, mimeType);
			}
		} catch {
			// no thumbnail; the card still works
		}
	}

	return { $type: 'app.bsky.embed.external', external };
}
