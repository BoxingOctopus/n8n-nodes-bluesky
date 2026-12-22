import {
	detectFacets,
	firstLink,
	graphemeLength,
	resolveMentions,
	truncateGraphemes,
	utf8Length,
} from '../lib/richtext';

const slice = (text: string, start: number, end: number) =>
	Buffer.from(text, 'utf8').subarray(start, end).toString('utf8');

describe('graphemeLength', () => {
	it('counts what people see, not UTF-16 units', () => {
		expect(graphemeLength('hello')).toBe(5);
		expect('👩‍👩‍👧‍👦'.length).toBe(11);
		expect(graphemeLength('👩‍👩‍👧‍👦')).toBe(1);
		expect(graphemeLength('🇨🇦 eh')).toBe(4);
	});

	it('accepts a post of 300 emoji that .length would reject', () => {
		const text = '🐙'.repeat(300);
		expect(text.length).toBe(600);
		expect(graphemeLength(text)).toBe(300);
	});
});

describe('truncateGraphemes', () => {
	it('leaves short text alone', () => {
		expect(truncateGraphemes('short', 10)).toBe('short');
	});

	it('cuts to the limit including the ellipsis', () => {
		const out = truncateGraphemes('abcdefghij', 5);
		expect(out).toBe('abcd…');
		expect(graphemeLength(out)).toBe(5);
	});
});

describe('detectFacets', () => {
	it('finds a link and strips trailing punctuation', () => {
		const text = 'Read it: https://nerdemporium.blog/post/.';
		const [facet] = detectFacets(text);
		expect(facet.features[0]).toEqual({
			$type: 'app.bsky.richtext.facet#link',
			uri: 'https://nerdemporium.blog/post/',
		});
		expect(slice(text, facet.index.byteStart, facet.index.byteEnd)).toBe(
			'https://nerdemporium.blog/post/',
		);
	});

	it('links bare domains with a real TLD but not file names', () => {
		const facets = detectFacets('see example.com and notes.txt');
		expect(facets).toHaveLength(1);
		expect(facets[0].features[0]).toMatchObject({ uri: 'https://example.com' });
	});

	it('uses UTF-8 byte offsets after multi-byte characters', () => {
		const text = '🐙 hi https://bsky.app';
		const [facet] = detectFacets(text);
		expect(facet.index.byteStart).toBe(utf8Length('🐙 hi '));
		expect(slice(text, facet.index.byteStart, facet.index.byteEnd)).toBe('https://bsky.app');
	});

	it('finds mentions with the handle as a placeholder', () => {
		const text = 'hey @ryan.bsky.social!';
		const [facet] = detectFacets(text);
		expect(facet.features[0]).toEqual({
			$type: 'app.bsky.richtext.facet#mention',
			did: 'ryan.bsky.social',
		});
		expect(slice(text, facet.index.byteStart, facet.index.byteEnd)).toBe('@ryan.bsky.social');
	});

	it('finds hashtags but not numbers or trailing punctuation', () => {
		const text = 'new post #music #1 #randomAccessMelodies.';
		const tags = detectFacets(text).map((f) => f.features[0]);
		expect(tags).toEqual([
			{ $type: 'app.bsky.richtext.facet#tag', tag: 'music' },
			{ $type: 'app.bsky.richtext.facet#tag', tag: 'randomAccessMelodies' },
		]);
	});

	it('finds cashtags', () => {
		const [facet] = detectFacets('buying $tsla today');
		expect(facet.features[0]).toEqual({ $type: 'app.bsky.richtext.facet#tag', tag: '$TSLA' });
	});

	it('returns facets in text order', () => {
		const facets = detectFacets('#tag https://a.com @b.bsky.social');
		const starts = facets.map((f) => f.index.byteStart);
		expect(starts).toEqual([...starts].sort((a, b) => a - b));
	});
});

describe('resolveMentions', () => {
	it('swaps handles for DIDs and drops ones that do not resolve', async () => {
		const facets = detectFacets('@real.bsky.social @ghost.bsky.social https://x.com');
		const resolve = jest.fn(async (h: string) =>
			h === 'real.bsky.social' ? 'did:plc:real' : undefined,
		);
		const out = await resolveMentions(facets, resolve);
		expect(out.map((f) => f.features[0])).toEqual([
			{ $type: 'app.bsky.richtext.facet#mention', did: 'did:plc:real' },
			{ $type: 'app.bsky.richtext.facet#link', uri: 'https://x.com' },
		]);
	});

	it('resolves each handle once', async () => {
		const resolve = jest.fn(async () => 'did:plc:x');
		await resolveMentions(detectFacets('@a.bsky.social @a.bsky.social'), resolve);
		expect(resolve).toHaveBeenCalledTimes(1);
	});
});

describe('firstLink', () => {
	it('returns the first link facet', () => {
		expect(firstLink(detectFacets('#x https://one.com https://two.com'))).toBe('https://one.com');
		expect(firstLink(detectFacets('no links here'))).toBeUndefined();
	});
});
