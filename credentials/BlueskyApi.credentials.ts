import {
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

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
}
