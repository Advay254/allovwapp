import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';

export class AllovWappApi implements ICredentialType {
  name = 'allovWappApi';
  displayName = 'AllovWapp API';
  documentationUrl = 'https://github.com/Advay254/allovwapp';
  icon = 'file:allovwapp.svg' as const;

  properties: INodeProperties[] = [
    {
      displayName: 'Server Address',
      name: 'baseUrl',
      type: 'string',
      default: '',
      placeholder: 'https://gateway.example.com',
      description: 'The address of your AllovWapp service, without a trailing slash',
      required: true,
    },
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      description:
        'Create it in AllovWapp under API keys. Give it only the permissions this workflow needs',
      required: true,
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: { headers: { Authorization: '=Bearer {{$credentials.apiKey}}' } },
  };

  test: ICredentialTestRequest = {
    request: { baseURL: '={{$credentials.baseUrl}}', url: '/api/v1/sessions', method: 'GET' },
  };
}
