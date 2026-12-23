import type { IExecuteFunctions } from 'n8n-workflow';
import { fetchWithRetry, parsePageMeta } from '../lib/linkcard';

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

describe('fetchWithRetry', () => {
	const ctxWith = (impl: jest.Mock) =>
		({ helpers: { httpRequest: impl } } as unknown as IExecuteFunctions);

	it('retries once after a timeout and returns the second answer', async () => {
		const httpRequest = jest
			.fn()
			.mockRejectedValueOnce(
				Object.assign(new Error('timeout of 5000ms exceeded'), { code: 'ECONNABORTED' }),
			)
			.mockResolvedValueOnce('<html>ok</html>');
		await expect(fetchWithRetry(ctxWith(httpRequest), { url: 'https://x.com' })).resolves.toBe(
			'<html>ok</html>',
		);
		expect(httpRequest).toHaveBeenCalledTimes(2);
		expect(httpRequest).toHaveBeenCalledWith(expect.objectContaining({ timeout: 5_000 }));
	});

	it('gives up after two attempts', async () => {
		const httpRequest = jest.fn().mockRejectedValue(new Error('socket hang up'));
		await expect(fetchWithRetry(ctxWith(httpRequest), { url: 'https://x.com' })).rejects.toThrow(
			'socket hang up',
		);
		expect(httpRequest).toHaveBeenCalledTimes(2);
	});

	it('does not retry a 404', async () => {
		const httpRequest = jest
			.fn()
			.mockRejectedValue(Object.assign(new Error('Not Found'), { response: { status: 404 } }));
		await expect(
			fetchWithRetry(ctxWith(httpRequest), { url: 'https://x.com/gone.png' }),
		).rejects.toThrow();
		expect(httpRequest).toHaveBeenCalledTimes(1);
	});

	it('retries a 503', async () => {
		const httpRequest = jest
			.fn()
			.mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { response: { status: 503 } }))
			.mockResolvedValueOnce('ok');
		await expect(fetchWithRetry(ctxWith(httpRequest), { url: 'https://x.com' })).resolves.toBe(
			'ok',
		);
	});
});
