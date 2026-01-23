import { BlueskyApi } from '../BlueskyApi.credentials';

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
});
