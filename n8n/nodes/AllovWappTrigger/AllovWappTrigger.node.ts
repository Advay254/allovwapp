import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  IDataObject,
  IHookFunctions,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionType, NodeOperationError } from 'n8n-workflow';

const EVENTS = [
  'message.received',
  'message.status',
  'message.reaction',
  'message.edited',
  'message.deleted',
  'chat.updated',
  'status.received',
  'session.status',
  'session.automation',
];
const TOLERANCE_SECONDS = 300;

/** Checks "t=<seconds>,v1=<hex>" against the raw body. Rejects old timestamps and bad signatures. */
export function signatureIsValid(
  secret: string,
  header: string,
  body: string,
  now = Date.now(),
): boolean {
  const parts = Object.fromEntries(
    header.split(',').map((piece) => {
      const [key, ...rest] = piece.trim().split('=');
      return [key ?? '', rest.join('=')];
    }),
  ) as Record<string, string>;
  const t = Number(parts['t']);
  const given = parts['v1'];
  if (!Number.isInteger(t) || !given) return false;
  if (Math.abs(Math.floor(now / 1000) - t) > TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(
    createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex'),
    'hex',
  );
  const actual = Buffer.from(given, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function api(
  ctx: IHookFunctions,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: IDataObject,
) {
  const credentials = await ctx.getCredentials('allovWappApi');
  const baseUrl = String(credentials.baseUrl).replace(/\/+$/, '');
  return (await ctx.helpers.httpRequestWithAuthentication.call(ctx, 'allovWappApi', {
    method,
    url: `${baseUrl}/api/v1${path}`,
    body,
    json: true,
  })) as IDataObject;
}

export class AllovWappTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'AllovWapp Trigger',
    name: 'allovWappTrigger',
    icon: 'file:allovwapp.svg',
    group: ['trigger'],
    version: 1,
    description: 'Starts a workflow when AllovWapp sends a signed webhook',
    defaults: { name: 'AllovWapp Trigger' },
    inputs: [],
    outputs: [NodeConnectionType.Main],
    credentials: [{ name: 'allovWappApi', required: true }],
    webhooks: [
      {
        name: 'default',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        path: 'allovwapp',
        rawBody: true,
      },
    ],
    properties: [
      {
        displayName: 'Events',
        name: 'events',
        type: 'multiOptions',
        default: ['message.received'],
        required: true,
        options: EVENTS.map((e) => ({ name: e, value: e })),
      },
      {
        displayName: 'Session ID',
        name: 'sessionId',
        type: 'string',
        default: '',
        description: 'Only events of this session. Leave empty for every session',
      },
    ],
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        return typeof data['endpointId'] === 'string' && typeof data['secret'] === 'string';
      },
      async create(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        const url = this.getNodeWebhookUrl('default');
        const sessionId = this.getNodeParameter('sessionId', '') as string;
        const created = await api(this, 'POST', '/webhooks', {
          url,
          events: this.getNodeParameter('events') as string[],
          ...(sessionId ? { sessionId } : {}),
        });
        const endpoint = created['endpoint'] as IDataObject | undefined;
        if (!endpoint || typeof created['secret'] !== 'string') {
          throw new NodeOperationError(
            this.getNode(),
            'AllovWapp did not return a webhook endpoint.',
          );
        }
        data['endpointId'] = endpoint['id'];
        data['secret'] = created['secret'];
        return true;
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        if (typeof data['endpointId'] === 'string') {
          // An API key may not delete endpoints. Turning it off stops every delivery.
          await api(this, 'PATCH', `/webhooks/${data['endpointId']}`, { active: false }).catch(
            () => undefined,
          );
        }
        delete data['endpointId'];
        delete data['secret'];
        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const data = this.getWorkflowStaticData('node');
    const req = this.getRequestObject();
    const secret = typeof data['secret'] === 'string' ? data['secret'] : '';
    const header = String(req.headers['x-allov-signature'] ?? '');
    const raw = req.rawBody ? req.rawBody.toString('utf8') : '';
    if (!secret || !header || !signatureIsValid(secret, header, raw)) {
      const res = this.getResponseObject();
      res.status(401).json({ error: 'Invalid signature' });
      return { noWebhookResponse: true };
    }
    return { workflowData: [this.helpers.returnJsonArray(this.getBodyData() as IDataObject)] };
  }
}
