import { Bluesky } from '../Bluesky.node';
import { IExecuteFunctions } from 'n8n-workflow';
import { BskyAgent } from '@atproto/api';

// Mock the @atproto/api module
jest.mock('@atproto/api');

describe('Bluesky Node', () => {
	let node: Bluesky;
	let mockExecuteFunctions: Partial<IExecuteFunctions>;

	beforeEach(() => {
		node = new Bluesky();
		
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
			getNodeParameter: jest.fn((param: string, index: number) => {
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
});
