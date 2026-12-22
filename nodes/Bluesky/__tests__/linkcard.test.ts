import { parsePageMeta } from '../lib/linkcard';

describe('parsePageMeta', () => {
	it('prefers Open Graph tags', () => {
		const html = `<html><head>
			<title>Fallback</title>
			<meta property="og:title" content="Why I Self-Host &amp; You Shouldn&#39;t">
			<meta property="og:description" content="A rant.">
			<meta property="og:image" content="/content/images/cover.png">
		</head></html>`;
		expect(parsePageMeta(html, 'https://nerdemporium.blog/post/')).toEqual({
			title: "Why I Self-Host & You Shouldn't",
			description: 'A rant.',
			image: 'https://nerdemporium.blog/content/images/cover.png',
		});
	});

	it('handles content before property and twitter tags', () => {
		const html = `<meta content="Tw title" name="twitter:title"><meta name="description" content="plain">`;
		expect(parsePageMeta(html, 'https://x.com')).toEqual({
			title: 'Tw title',
			description: 'plain',
			image: undefined,
		});
	});

	it('falls back to <title>', () => {
		expect(parsePageMeta('<title> Just a title </title>', 'https://x.com').title).toBe(
			'Just a title',
		);
	});
});
