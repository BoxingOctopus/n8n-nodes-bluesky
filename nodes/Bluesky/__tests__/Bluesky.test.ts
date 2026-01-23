import { Bluesky } from '../Bluesky.node';
import { IExecuteFunctions } from 'n8n-workflow';
import { BskyAgent, RichText } from '@atproto/api';

// Mock the @atproto/api module
jest.mock('@atproto/api');

describe('Bluesky Node', () => {
	let node: Bluesky;
	let mockExecuteFunctions: Partial<IExecuteFunctions>;

	beforeEach(() => {
		node = new Bluesky();
		
		// Mock RichText
		const mockRichText = {
			text: '',
			facets: undefined,
			detectFacets: jest.fn().mockResolvedValue(undefined),
		};
		(RichText as jest.MockedClass<typeof RichText>).mockImplementation(({ text }: any) => {
			mockRichText.text = text;
			return mockRichText as any;
		});

		// Mock BskyAgent
		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn().mockResolvedValue({
				uri: 'at://did:plc:test/app.bsky.feed.post/test123',
				cid: 'test-cid-123',
				createdAt: new Date().toISOString(),
			}),
		};

		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		mockExecuteFunctions = {
			getInputData: jest.fn().mockReturnValue([
				{
					json: {},
				},
			]),
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return 'Test post from n8n';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
			getCredentials: jest.fn().mockResolvedValue({
				serviceUrl: 'https://bsky.social',
				handle: 'test.bsky.social',
				appPassword: 'test-password',
			}),
			continueOnFail: jest.fn().mockReturnValue(false),
		};
	});

	it('should be defined', () => {
		expect(node).toBeDefined();
		expect(node.description).toBeDefined();
		expect(node.description.displayName).toBe('Bluesky');
	});

	it('should have correct node properties', () => {
		expect(node.description.name).toBe('bluesky');
		expect(node.description.group).toContain('transform');
		expect(node.description.version).toBe(1);
		expect(node.description.credentials).toHaveLength(1);
		expect(node.description.credentials![0].name).toBe('blueskyApi');
	});

	it('should execute post operation successfully', async () => {
		const result = await node.execute.call(mockExecuteFunctions as IExecuteFunctions);

		expect(result).toBeDefined();
		expect(result[0]).toHaveLength(1);
		expect(result[0][0].json).toHaveProperty('uri');
		expect(result[0][0].json).toHaveProperty('cid');
		expect(result[0][0].json).toHaveProperty('text');
		expect(result[0][0].json.text).toBe('Test post from n8n');
	});

	it('should authenticate with Bluesky API', async () => {
		await node.execute.call(mockExecuteFunctions as IExecuteFunctions);

		expect(BskyAgent).toHaveBeenCalledWith({ service: 'https://bsky.social' });
		const mockAgent = (BskyAgent as jest.MockedClass<typeof BskyAgent>).mock.results[0].value;
		expect(mockAgent.login).toHaveBeenCalledWith({
			identifier: 'test.bsky.social',
			password: 'test-password',
		});
	});

	it('should handle post with text', async () => {
		// Create a fresh mock agent for this test
		const freshMockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn().mockResolvedValue({
				uri: 'at://did:plc:test/app.bsky.feed.post/test123',
				cid: 'test-cid-123',
				createdAt: new Date().toISOString(),
			}),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => freshMockAgent as any);

		// Create fresh mock execute functions with new text
		const freshMockExecuteFunctions = {
			...mockExecuteFunctions,
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return 'Hello Bluesky!';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
		};

		const result = await node.execute.call(freshMockExecuteFunctions as IExecuteFunctions);

		expect(result[0][0].json.text).toBe('Hello Bluesky!');
		expect(freshMockAgent.post).toHaveBeenCalledWith({
			text: 'Hello Bluesky!',
		});
	});

	it('should handle errors when continueOnFail is false', async () => {
		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn().mockRejectedValue(new Error('Post failed')),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		await expect(
			node.execute.call(mockExecuteFunctions as IExecuteFunctions)
		).rejects.toThrow('Post failed');
	});

	it('should handle errors when continueOnFail is true', async () => {
		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn().mockRejectedValue(new Error('Post failed')),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		(mockExecuteFunctions.continueOnFail as jest.Mock).mockReturnValue(true);

		const result = await node.execute.call(mockExecuteFunctions as IExecuteFunctions);

		expect(result[0][0].json).toHaveProperty('error');
		expect(result[0][0].json.error).toBe('Post failed');
	});

	it('should handle post with images', async () => {
		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			uploadBlob: jest.fn().mockResolvedValue({
				data: {
					blob: {
						$type: 'blob',
						ref: { $link: 'test-link' },
						mimeType: 'image/jpeg',
						size: 12345,
					},
				},
			}),
			post: jest.fn().mockResolvedValue({
				uri: 'at://did:plc:test/app.bsky.feed.post/test123',
				cid: 'test-cid-123',
				createdAt: new Date().toISOString(),
			}),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		const mockImageBuffer = Buffer.from('fake-image-data');
		const freshMockExecuteFunctions = {
			...mockExecuteFunctions,
			getInputData: jest.fn().mockReturnValue([
				{
					json: {},
					binary: {
						image1: {
							data: 'fake-image-data',
							mimeType: 'image/jpeg',
							fileName: 'test.jpg',
						},
					},
				},
			]),
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return 'Post with image';
				if (param === 'images') return 'image1';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
			helpers: {
				...mockExecuteFunctions.helpers,
				getBinaryDataBuffer: jest.fn().mockResolvedValue(mockImageBuffer),
			} as any,
		};

		const result = await node.execute.call(freshMockExecuteFunctions as IExecuteFunctions);

		expect(result[0][0].json.text).toBe('Post with image');
		expect(mockAgent.uploadBlob).toHaveBeenCalled();
		expect(mockAgent.post).toHaveBeenCalledWith(
			expect.objectContaining({
				text: 'Post with image',
				embed: expect.objectContaining({
					$type: 'app.bsky.embed.images',
					images: expect.arrayContaining([
						expect.objectContaining({
							image: expect.any(Object),
							alt: 'test.jpg',
						}),
					]),
				}),
			}),
		);
	});

	it('should reject more than 4 images', async () => {
		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn(),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		const freshMockExecuteFunctions = {
			...mockExecuteFunctions,
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return 'Post with too many images';
				if (param === 'images') return 'img1,img2,img3,img4,img5';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
		};

		await expect(
			node.execute.call(freshMockExecuteFunctions as IExecuteFunctions)
		).rejects.toThrow('Bluesky supports a maximum of 4 images per post');
	});

	it('should auto-parse links and mentions using RichText', async () => {
		const mockRichText = {
			text: 'Check out https://example.com and @user.bsky.social',
			facets: [
				{
					index: { byteStart: 10, byteEnd: 28 },
					features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://example.com' }],
				},
				{
					index: { byteStart: 33, byteEnd: 50 },
					features: [{ $type: 'app.bsky.richtext.facet#mention', did: 'did:plc:test' }],
				},
			],
			detectFacets: jest.fn().mockResolvedValue(undefined),
		};

		(RichText as jest.MockedClass<typeof RichText>).mockImplementation(({ text }: any) => {
			mockRichText.text = text;
			return mockRichText as any;
		});

		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn().mockResolvedValue({
				uri: 'at://did:plc:test/app.bsky.feed.post/test123',
				cid: 'test-cid-123',
				createdAt: new Date().toISOString(),
			}),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		const freshMockExecuteFunctions = {
			...mockExecuteFunctions,
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return 'Check out https://example.com and @user.bsky.social';
				if (param === 'images') return '';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
		};

		const result = await node.execute.call(freshMockExecuteFunctions as IExecuteFunctions);

		expect(result[0][0].json.text).toBe('Check out https://example.com and @user.bsky.social');
		expect(result[0][0].json.facets).toBeDefined();
		expect(mockRichText.detectFacets).toHaveBeenCalled();
		expect(mockAgent.post).toHaveBeenCalledWith(
			expect.objectContaining({
				text: 'Check out https://example.com and @user.bsky.social',
				facets: mockRichText.facets,
			}),
		);
	});

	it('should allow disabling auto-parse', async () => {
		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn().mockResolvedValue({
				uri: 'at://did:plc:test/app.bsky.feed.post/test123',
				cid: 'test-cid-123',
				createdAt: new Date().toISOString(),
			}),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		const freshMockExecuteFunctions = {
			...mockExecuteFunctions,
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return 'Plain text without parsing';
				if (param === 'images') return '';
				if (param === 'additionalFields') return { disableAutoParse: true };
				return '';
			}) as any,
		};

		const result = await node.execute.call(freshMockExecuteFunctions as IExecuteFunctions);

		expect(result[0][0].json.text).toBe('Plain text without parsing');
		expect(result[0][0].json.facets).toBeUndefined();
		expect(mockAgent.post).toHaveBeenCalledWith(
			expect.objectContaining({
				text: 'Plain text without parsing',
				facets: undefined,
			}),
		);
	});

	it('should reject posts exceeding 300 characters', async () => {
		const longText = 'a'.repeat(301); // 301 characters

		const freshMockExecuteFunctions = {
			...mockExecuteFunctions,
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return longText;
				if (param === 'images') return '';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
		};

		await expect(
			node.execute.call(freshMockExecuteFunctions as IExecuteFunctions)
		).rejects.toThrow('exceeds Bluesky\'s 300 character limit');
	});

	it('should accept posts with exactly 300 characters', async () => {
		const exactText = 'a'.repeat(300); // Exactly 300 characters

		const mockAgent = {
			login: jest.fn().mockResolvedValue(undefined),
			post: jest.fn().mockResolvedValue({
				uri: 'at://did:plc:test/app.bsky.feed.post/test123',
				cid: 'test-cid-123',
				createdAt: new Date().toISOString(),
			}),
		};
		(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

		const mockRichText = {
			text: exactText,
			facets: undefined,
			detectFacets: jest.fn().mockResolvedValue(undefined),
		};
		(RichText as jest.MockedClass<typeof RichText>).mockImplementation(({ text }: any) => {
			mockRichText.text = text;
			return mockRichText as any;
		});

		const freshMockExecuteFunctions = {
			...mockExecuteFunctions,
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return exactText;
				if (param === 'images') return '';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
		};

		const result = await node.execute.call(freshMockExecuteFunctions as IExecuteFunctions);

		expect(result[0][0].json.text).toBe(exactText);
		expect((result[0][0].json.text as string).length).toBe(300);
	});
});
