import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestMethods,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionType, NodeOperationError } from 'n8n-workflow';
import { allovWappProperties } from './description';

type Call = { method: IHttpRequestMethods; path: string; qs?: IDataObject; body?: IDataObject };

export class AllovWapp implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'AllovWapp',
    name: 'allovWapp',
    icon: 'file:allovwapp.svg',
    group: ['output'],
    version: 1,
    subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
    description: 'Send WhatsApp messages, read sessions and messages, and run flows',
    defaults: { name: 'AllovWapp' },
    inputs: [NodeConnectionType.Main],
    outputs: [NodeConnectionType.Main],
    usableAsTool: true,
    credentials: [{ name: 'allovWappApi', required: true }],
    properties: allovWappProperties,
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const out: INodeExecutionData[] = [];
    const credentials = await this.getCredentials('allovWappApi');
    const baseUrl = String(credentials.baseUrl).replace(/\/+$/, '');

    for (let i = 0; i < items.length; i += 1) {
      try {
        const resource = this.getNodeParameter('resource', i) as string;
        const operation = this.getNodeParameter('operation', i) as string;
        const call = build(this, resource, operation, i);
        const result = (await this.helpers.httpRequestWithAuthentication.call(
          this,
          'allovWappApi',
          {
            method: call.method,
            url: `${baseUrl}/api/v1${call.path}`,
            qs: call.qs,
            body: call.body,
            json: true,
          },
        )) as IDataObject;
        const rows = Array.isArray(result['items']) ? (result['items'] as IDataObject[]) : [result];
        for (const row of rows) out.push({ json: row, pairedItem: { item: i } });
      } catch (error) {
        if (this.continueOnFail()) {
          out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
          continue;
        }
        if (error instanceof NodeOperationError) throw error;
        throw new NodeApiError(this.getNode(), error as never, { itemIndex: i });
      }
    }
    return [out];
  }
}

function build(ctx: IExecuteFunctions, resource: string, operation: string, i: number): Call {
  const p = (name: string): string => ctx.getNodeParameter(name, i, '') as string;
  const opts = ctx.getNodeParameter('options', i, {}) as IDataObject;
  const clean = (o: IDataObject): IDataObject =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined));
  if (resource === 'session') {
    if (operation === 'getAll') return { method: 'GET', path: '/sessions' };
    if (operation === 'get') return { method: 'GET', path: `/sessions/${p('sessionId')}` };
  }
  if (resource === 'message') {
    if (operation === 'sendText') {
      return {
        method: 'POST',
        path: `/sessions/${p('sessionId')}/messages`,
        body: clean({ type: 'text', to: p('to'), text: p('text'), replyTo: opts['replyTo'] }),
      };
    }
    if (operation === 'sendMedia') {
      return {
        method: 'POST',
        path: `/sessions/${p('sessionId')}/messages`,
        body: clean({
          type: p('mediaType'),
          to: p('to'),
          url: p('url'),
          caption: opts['caption'],
          fileName: opts['fileName'],
        }),
      };
    }
    if (operation === 'get') return { method: 'GET', path: `/messages/${p('messageId')}` };
    if (operation === 'getAll') {
      return {
        method: 'GET',
        path: '/messages',
        qs: clean({ sessionId: opts['sessionId'], chatId: opts['chatId'], limit: opts['limit'] }),
      };
    }
  }
  if (resource === 'flow') {
    if (operation === 'getAll') return { method: 'GET', path: '/flows', qs: { state: 'all' } };
    if (['publish', 'unpublish'].includes(operation)) {
      return { method: 'POST', path: `/flows/${p('flowId')}/${operation}`, body: {} };
    }
    if (operation === 'test') {
      return { method: 'POST', path: `/flows/${p('flowId')}/test`, body: { mode: p('testMode') } };
    }
  }
  throw new NodeOperationError(ctx.getNode(), `Unknown operation ${resource}: ${operation}`, {
    itemIndex: i,
  });
}
