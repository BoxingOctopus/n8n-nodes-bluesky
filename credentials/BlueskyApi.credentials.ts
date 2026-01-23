import {
	ICredentialDataDecryptedObject,
	ICredentialType,
	INodeCredentialTestResult,
	INodeProperties,
} from 'n8n-workflow';
import { BskyAgent } from '@atproto/api';

export class BlueskyApi implements ICredentialType {
	name = 'blueskyApi';
	displayName = 'Bluesky API';
	documentationUrl = 'https://atproto.com';
	properties: INodeProperties[] = [
		{
			displayName: 'Service URL',
			name: 'serviceUrl',
			type: 'string',
			default: 'https://bsky.social',
			description: 'The Bluesky service URL',
		},
		{
			displayName: 'Handle',
			name: 'handle',
			type: 'string',
			default: '',
			required: true,
			description: 'Your Bluesky handle (e.g., username.bsky.social)',
		},
		{
			displayName: 'App Password',
			name: 'appPassword',
			type: 'string',
			typeOptions: {
				password: true,
			},
			default: '',
			required: true,
			description: 'Your Bluesky app password (generate at https://bsky.app/settings/app-passwords)',
		},
	];

	// @ts-ignore - test method is supported by n8n but not in the type definition
	async test(
		credential: ICredentialDataDecryptedObject,
	): Promise<INodeCredentialTestResult> {
		const { serviceUrl, handle, appPassword } = credential as {
			serviceUrl?: string;
			handle: string;
			appPassword: string;
		};

		const agent = new BskyAgent({ service: serviceUrl || 'https://bsky.social' });

		try {
			// Attempt to authenticate
			await agent.login({
				identifier: handle,
				password: appPassword,
			});

			// Verify connection by fetching the profile
			const profile = await agent.getProfile({ actor: handle });

			return {
				status: 'OK',
				message: `Successfully connected to Bluesky account: ${profile.data.displayName || handle}`,
			};
		} catch (error) {
			return {
				status: 'Error',
				message: error instanceof Error ? error.message : 'Failed to connect to Bluesky',
			};
		}
	}
}
