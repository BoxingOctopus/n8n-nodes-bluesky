import { BlueskyApi } from '../BlueskyApi.credentials';
import { BskyAgent } from '@atproto/api';

// Mock the @atproto/api module
jest.mock('@atproto/api');

describe('BlueskyApi Credentials', () => {
	let credentials: BlueskyApi;

	beforeEach(() => {
		credentials = new BlueskyApi();
	});

	it('should be defined', () => {
		expect(credentials).toBeDefined();
	});

	it('should have correct name', () => {
		expect(credentials.name).toBe('blueskyApi');
	});

	it('should have correct display name', () => {
		expect(credentials.displayName).toBe('Bluesky API');
	});

	it('should have properties defined', () => {
		expect(credentials.properties).toBeDefined();
		expect(credentials.properties.length).toBeGreaterThan(0);
	});

	it('should have serviceUrl property', () => {
		const serviceUrlProp = credentials.properties.find(p => p.name === 'serviceUrl');
		expect(serviceUrlProp).toBeDefined();
		expect(serviceUrlProp?.default).toBe('https://bsky.social');
	});

	it('should have handle property', () => {
		const handleProp = credentials.properties.find(p => p.name === 'handle');
		expect(handleProp).toBeDefined();
		expect(handleProp?.required).toBe(true);
	});

	it('should have appPassword property', () => {
		const appPasswordProp = credentials.properties.find(p => p.name === 'appPassword');
		expect(appPasswordProp).toBeDefined();
		expect(appPasswordProp?.required).toBe(true);
		expect(appPasswordProp?.typeOptions?.password).toBe(true);
	});

	describe('test method', () => {
		it('should successfully test valid credentials', async () => {
			const mockAgent = {
				login: jest.fn().mockResolvedValue(undefined),
				getProfile: jest.fn().mockResolvedValue({
					data: {
						displayName: 'Test User',
						handle: 'test.bsky.social',
					},
				}),
			};

			(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

			const result = await credentials.test({
				serviceUrl: 'https://bsky.social',
				handle: 'test.bsky.social',
				appPassword: 'test-password',
			});

			expect(result.status).toBe('OK');
			expect(result.message).toContain('Successfully connected');
			expect(BskyAgent).toHaveBeenCalledWith({ service: 'https://bsky.social' });
			expect(mockAgent.login).toHaveBeenCalledWith({
				identifier: 'test.bsky.social',
				password: 'test-password',
			});
			expect(mockAgent.getProfile).toHaveBeenCalledWith({ actor: 'test.bsky.social' });
		});

		it('should use default service URL when not provided', async () => {
			const mockAgent = {
				login: jest.fn().mockResolvedValue(undefined),
				getProfile: jest.fn().mockResolvedValue({
					data: {
						displayName: 'Test User',
						handle: 'test.bsky.social',
					},
				}),
			};

			(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

			const result = await credentials.test({
				handle: 'test.bsky.social',
				appPassword: 'test-password',
			});

			expect(result.status).toBe('OK');
			expect(BskyAgent).toHaveBeenCalledWith({ service: 'https://bsky.social' });
		});

		it('should handle authentication errors', async () => {
			const mockAgent = {
				login: jest.fn().mockRejectedValue(new Error('Invalid identifier or password')),
				getProfile: jest.fn(),
			};

			(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

			const result = await credentials.test({
				serviceUrl: 'https://bsky.social',
				handle: 'test.bsky.social',
				appPassword: 'wrong-password',
			});

			expect(result.status).toBe('Error');
			expect(result.message).toContain('Invalid handle or app password');
			expect(mockAgent.getProfile).not.toHaveBeenCalled();
		});

		it('should handle profile fetch errors', async () => {
			const mockAgent = {
				login: jest.fn().mockResolvedValue(undefined),
				getProfile: jest.fn().mockRejectedValue(new Error('Profile not found')),
			};

			(BskyAgent as jest.MockedClass<typeof BskyAgent>).mockImplementation(() => mockAgent as any);

			const result = await credentials.test({
				serviceUrl: 'https://bsky.social',
				handle: 'test.bsky.social',
				appPassword: 'test-password',
			});

			expect(result.status).toBe('Error');
			expect(result.message).toContain('Failed to connect to Bluesky');
			expect(result.message).toContain('Profile not found');
		});
	});
});
