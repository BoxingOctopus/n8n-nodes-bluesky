/**
 * Rich text helpers for Bluesky posts.
 *
 * Facet detection is ported from @atproto/api's rich-text module (MIT,
 * https://github.com/bluesky-social/atproto) so links, mentions and tags are
 * detected the same way the official clients detect them. Facet indices are
 * UTF-8 byte offsets, as the app.bsky.richtext.facet lexicon requires.
 */

export const MAX_POST_GRAPHEMES = 300;

export interface Facet {
	$type?: 'app.bsky.richtext.facet';
	index: { byteStart: number; byteEnd: number };
	features: FacetFeature[];
}

export type FacetFeature =
	| { $type: 'app.bsky.richtext.facet#link'; uri: string }
	| { $type: 'app.bsky.richtext.facet#mention'; did: string }
	| { $type: 'app.bsky.richtext.facet#tag'; tag: string };

const MENTION_REGEX = /(^|\s|\()(@)([a-zA-Z0-9.-]+)(\b)/g;
const URL_REGEX = /(^|\s|\()((https?:\/\/[\S]+)|((?<domain>[a-z][a-z0-9]*(\.[a-z0-9]+)+)[\S]*))/gim;
const TRAILING_PUNCTUATION_REGEX = /\p{P}+$/gu;
// eslint-disable-next-line no-misleading-character-class
const TAG_REGEX =
	/(^|\s)[#＃]((?!\ufe0f)[^\s\u00AD\u2060\u200A\u200B\u200C\u200D\u20e2]*[^\d\s\p{P}\u00AD\u2060\u200A\u200B\u200C\u200D\u20e2]+[^\s\u00AD\u2060\u200A\u200B\u200C\u200D\u20e2]*)?/gu;
const CASHTAG_REGEX = /(^|\s|\()\$([A-Za-z][A-Za-z0-9]{0,4})(?=\s|$|[.,;:!?)"'\u2019])/gu;

/**
 * Bare domains (no http://) are only linked when the last label is a known
 * TLD. The official client ships the full IANA list; this keeps the common
 * generic TLDs plus every two-letter country code, which covers nearly all
 * real-world bare links without a runtime dependency.
 */
const GENERIC_TLDS = new Set([
	'com',
	'net',
	'org',
	'edu',
	'gov',
	'mil',
	'int',
	'info',
	'biz',
	'name',
	'pro',
	'app',
	'dev',
	'io',
	'ai',
	'blog',
	'social',
	'xyz',
	'site',
	'online',
	'store',
	'shop',
	'tech',
	'news',
	'art',
	'design',
	'page',
	'website',
	'space',
	'live',
	'music',
	'games',
	'game',
	'cloud',
	'email',
	'media',
	'studio',
	'zone',
	'one',
	'world',
	'life',
	'link',
	'click',
	'club',
	'fun',
	'top',
	'wiki',
	'codes',
	'tools',
	'software',
	'systems',
	'network',
	'digital',
	'agency',
	'company',
	'solutions',
	'gg',
	'tv',
	'me',
	'co',
	'us',
	'uk',
	'ca',
	'test',
]);

function isValidDomain(domain: string): boolean {
	const tld = domain.toLowerCase().split('.').pop() ?? '';
	return GENERIC_TLDS.has(tld) || /^[a-z]{2}$/.test(tld);
}

const encoder = new TextEncoder();

/** UTF-8 byte offset of a UTF-16 string index. */
export function utf8Index(text: string, utf16Index: number): number {
	return encoder.encode(text.slice(0, utf16Index)).length;
}

export function utf8Length(text: string): number {
	return encoder.encode(text).length;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Count user-perceived characters, which is what Bluesky's 300 limit counts. */
export function graphemeLength(text: string): number {
	return Array.from(segmenter.segment(text)).length;
}

/** Cut text to at most `max` graphemes, adding an ellipsis when it cuts. */
export function truncateGraphemes(text: string, max: number): string {
	if (graphemeLength(text) <= max) return text;
	const parts: string[] = [];
	for (const { segment } of segmenter.segment(text)) {
		if (parts.length >= max - 1) break;
		parts.push(segment);
	}
	return parts.join('').trimEnd() + '…';
}

/**
 * Detect link, mention and tag facets. Mention facets carry the bare handle
 * in `did`; call resolveMentions() before posting.
 */
export function detectFacets(text: string): Facet[] {
	const facets: Facet[] = [];
	let match: RegExpExecArray | null;

	const mentionRe = new RegExp(MENTION_REGEX);
	while ((match = mentionRe.exec(text))) {
		const handle = match[3];
		if (!isValidDomain(handle) && !handle.endsWith('.test')) continue;
		const start = text.indexOf(handle, match.index) - 1;
		facets.push({
			$type: 'app.bsky.richtext.facet',
			index: {
				byteStart: utf8Index(text, start),
				byteEnd: utf8Index(text, start + handle.length + 1),
			},
			features: [{ $type: 'app.bsky.richtext.facet#mention', did: handle }],
		});
	}

	const urlRe = new RegExp(URL_REGEX);
	while ((match = urlRe.exec(text))) {
		let uri = match[2];
		if (!uri.startsWith('http')) {
			const domain = match.groups?.domain;
			if (!domain || !isValidDomain(domain)) continue;
			uri = `https://${uri}`;
		}
		const start = text.indexOf(match[2], match.index);
		let end = start + match[2].length;
		if (/[.,;:!?]$/.test(uri)) {
			uri = uri.slice(0, -1);
			end--;
		}
		if (/[)]$/.test(uri) && !uri.includes('(')) {
			uri = uri.slice(0, -1);
			end--;
		}
		facets.push({
			$type: 'app.bsky.richtext.facet',
			index: { byteStart: utf8Index(text, start), byteEnd: utf8Index(text, end) },
			features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
		});
	}

	const tagRe = new RegExp(TAG_REGEX);
	while ((match = tagRe.exec(text))) {
		const leading = match[1];
		let tag = match[2];
		if (!tag) continue;
		tag = tag.trim().replace(TRAILING_PUNCTUATION_REGEX, '');
		if (tag.length === 0 || graphemeLength(tag) > 64) continue;
		const index = match.index + leading.length;
		facets.push({
			$type: 'app.bsky.richtext.facet',
			index: {
				byteStart: utf8Index(text, index),
				byteEnd: utf8Index(text, index + 1 + tag.length),
			},
			features: [{ $type: 'app.bsky.richtext.facet#tag', tag }],
		});
	}

	const cashtagRe = new RegExp(CASHTAG_REGEX);
	while ((match = cashtagRe.exec(text))) {
		const leading = match[1];
		const ticker = match[2];
		if (!ticker) continue;
		const index = match.index + leading.length;
		facets.push({
			$type: 'app.bsky.richtext.facet',
			index: {
				byteStart: utf8Index(text, index),
				byteEnd: utf8Index(text, index + 1 + ticker.length),
			},
			features: [{ $type: 'app.bsky.richtext.facet#tag', tag: '$' + ticker.toUpperCase() }],
		});
	}

	return facets.sort((a, b) => a.index.byteStart - b.index.byteStart);
}

/**
 * Replace handles in mention facets with DIDs. Mentions whose handle does not
 * resolve are dropped, so the text stays plain rather than linking nowhere.
 */
export async function resolveMentions(
	facets: Facet[],
	resolveHandle: (handle: string) => Promise<string | undefined>,
): Promise<Facet[]> {
	const cache = new Map<string, string | undefined>();
	const out: Facet[] = [];
	for (const facet of facets) {
		const feature = facet.features[0];
		if (feature.$type !== 'app.bsky.richtext.facet#mention') {
			out.push(facet);
			continue;
		}
		const handle = feature.did;
		if (!cache.has(handle)) cache.set(handle, await resolveHandle(handle));
		const did = cache.get(handle);
		if (did) out.push({ ...facet, features: [{ ...feature, did }] });
	}
	return out;
}

/** The first link in the text, for a link preview card. */
export function firstLink(facets: Facet[]): string | undefined {
	for (const facet of facets) {
		for (const feature of facet.features) {
			if (feature.$type === 'app.bsky.richtext.facet#link') return feature.uri;
		}
	}
	return undefined;
}
