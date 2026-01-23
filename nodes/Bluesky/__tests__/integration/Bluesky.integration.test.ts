/**
 * Integration tests for Bluesky node
 * 
 * These tests require valid Bluesky credentials set as environment variables:
 * - BLUESKY_TEST_HANDLE: Your Bluesky handle (e.g., username.bsky.social)
 * - BLUESKY_TEST_APP_PASSWORD: Your Bluesky app password
 * - BLUESKY_TEST_SERVICE_URL: Optional, defaults to https://bsky.social
 * 
 * These tests make actual API calls to Bluesky and should be run with caution.
 */

import { Bluesky } from '../../Bluesky.node';
import { IExecuteFunctions } from 'n8n-workflow';
import { BskyAgent } from '@atproto/api';

// Skip integration tests if credentials are not provided
const shouldRunIntegrationTests =
	process.env.BLUESKY_TEST_HANDLE && process.env.BLUESKY_TEST_APP_PASSWORD;

const describeIf = shouldRunIntegrationTests ? describe : describe.skip;

describeIf('Bluesky Integration Tests', () => {
	const handle = process.env.BLUESKY_TEST_HANDLE || '';
	const appPassword = process.env.BLUESKY_TEST_APP_PASSWORD || '';
	const serviceUrl = process.env.BLUESKY_TEST_SERVICE_URL || 'https://bsky.social';

	let node: Bluesky;
	let mockExecuteFunctions: Partial<IExecuteFunctions>;

	beforeAll(() => {
		node = new Bluesky();
	});

	beforeEach(() => {
		mockExecuteFunctions = {
			getInputData: jest.fn().mockReturnValue([
				{
					json: {},
				},
			]),
			getNodeParameter: jest.fn((param: string) => {
				if (param === 'operation') return 'post';
				if (param === 'text') return 'Test post from n8n integration test';
				if (param === 'images') return '';
				if (param === 'additionalFields') return {};
				return '';
			}) as any,
			getCredentials: jest.fn().mockResolvedValue({
				serviceUrl,
				handle,
				appPassword,
			}),
			continueOnFail: jest.fn().mockReturnValue(false),
			helpers: {
				getBinaryDataBuffer: jest.fn(),
			} as any,
		};
	});

	it('should successfully authenticate with Bluesky API', async () => {
		const agent = new BskyAgent({ service: serviceUrl });
		
		await expect(
			agent.login({
				identifier: handle,
				password: appPassword,
			})
		).resolves.not.toThrow();

		expect(agent.session).toBeDefined();
	});

	it('should fetch user profile', async () => {
		const agent = new BskyAgent({ service: serviceUrl });
		await agent.login({
			identifier: handle,
			password: appPassword,
		});

		const profile = await agent.getProfile({ actor: handle });

		expect(profile.data).toBeDefined();
		expect(profile.data.handle).toBe(handle);
	});

	it('should create a post via the node', async () => {
		const testText = `Integration test post - ${new Date().toISOString()}`;
		
		(mockExecuteFunctions.getNodeParameter as jest.Mock).mockImplementation((param: string) => {
			if (param === 'operation') return 'post';
			if (param === 'text') return testText;
			if (param === 'images') return '';
			if (param === 'additionalFields') return {};
			return '';
		});

		const result = await node.execute.call(mockExecuteFunctions as IExecuteFunctions);

		expect(result).toBeDefined();
		expect(result[0]).toHaveLength(1);
		expect(result[0][0].json).toHaveProperty('uri');
		expect(result[0][0].json).toHaveProperty('cid');
		expect(result[0][0].json.text).toBe(testText);
	}, 30000); // 30 second timeout for API calls

	it('should test credentials via test method', async () => {
		const { BlueskyApi } = await import('../../../../credentials/BlueskyApi.credentials');
		const credentials = new BlueskyApi();

		const result = await credentials.test({
			serviceUrl,
			handle,
			appPassword,
		});

		expect(result.status).toBe('OK');
		expect(result.message).toContain('Successfully connected');
	}, 30000);
});
