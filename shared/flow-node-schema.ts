/**
 * What every flow step takes and gives, in words a program or an AI can follow. The Record types
 * make a new node type fail the build until it is described here.
 */
import { FLOW_SPECS, handlesOf, isTrigger } from './flow-nodes.js';
import { FLOW_NODE_TYPES, OPERATORS, NO_RIGHT_OPERATORS, type FlowNodeType } from './flow-model.js';
import { FLOW_UTILITIES, GROUP_OPERATIONS } from './flow-tool-catalog.js';

interface NodeDoc {
  /** Config field name to what it holds. Text fields accept {{references}} unless said otherwise. */
  fields: Record<string, string>;
  /** For triggers: what {{trigger.*}} reads. */
  triggerVariables?: Record<string, string>;
  /** What {{nodes["Step name"].output.*}} reads. */
  outputFields?: string[];
  example?: Record<string, unknown>;
}

const SESSION = 'Optional session id. Default: the session of the trigger.';
const CONDITION_ROOT =
  'Required. A condition group: {"op":"and"|"or","not"?:boolean,"items":[condition or group]}. See conditionGroup.';
const EXAMPLE_ROOT = {
  root: { op: 'and', items: [{ left: '{{trigger.text}}', operator: 'contains', right: 'hello' }] },
};

const DOCS: Record<FlowNodeType, NodeDoc> = {
  'trigger.message': {
    fields: {
      chatType: '"direct" (default), "group" or "any".',
      senders: 'List of phone numbers in digits. Empty means everyone.',
      mode: '"any", "contains", "starts_with", "equals" or "wildcard".',
      value: 'Text to look for. Required unless mode is "any".',
    },
    triggerVariables: {
      text: 'Message text or caption.',
      command: 'First word of the text.',
      args: 'The rest of the text.',
      type: 'text, image, document, audio, voice, video, sticker, location, contact, other.',
      chatId: 'Chat address.',
      isGroup: 'true in a group.',
      from: 'Sender phone number.',
      fromJid: 'Sender address.',
      fromName: 'Sender name.',
      messageId: 'Id of the stored message.',
      providerMessageId: 'WhatsApp message id.',
      sessionId: 'Session id.',
      media: 'null, or {mimetype,size,fileName,seconds}. Read {{trigger.media.fileName}}.',
      mediaUrl:
        'For a message with a file: a download address that needs no login and works for 10 minutes after the run starts. Empty otherwise. Hidden in stored runs.',
      timestamp: 'ISO time.',
    },
  },
  'trigger.webhook': {
    fields: { sample: 'Object used as test data.' },
    triggerVariables: {
      body: 'The JSON sent to the secret address. Its top level keys can also be read directly.',
    },
  },
  'trigger.schedule': {
    fields: { cron: 'Five field cron, for example "0 9 * * *".', timezone: 'IANA name.' },
    triggerVariables: { scheduledFor: 'ISO time.', timezone: 'IANA name.' },
  },
  'trigger.session_status': {
    fields: { statuses: 'List of session statuses, for example ["disconnected"].' },
    triggerVariables: {
      sessionId: '',
      name: 'Session name.',
      status: '',
      previousStatus: '',
      reason: '',
    },
  },
  'trigger.status_received': {
    fields: { senders: 'List of phone numbers. Empty means every contact.' },
    triggerVariables: { from: '', fromName: '', type: '', text: '', sessionId: '', postedAt: '' },
  },
  'trigger.error': {
    fields: { sample: 'Object used as test data.' },
    triggerVariables: {
      workflow: '{id,name}',
      run: '{id,status,trigger,startedAt,finishedAt,url}',
      node: '{id,name,type} or null',
      error: '{code,message,cause,hint,attempts,statusCode,snippet}',
    },
  },
  'trigger.called': {
    fields: { inputs: 'List of {"name": string}.', sample: 'Object used as test data.' },
    triggerVariables: { '<input name>': 'Each input passed by the calling flow.' },
  },
  'logic.if': {
    fields: { root: CONDITION_ROOT },
    outputFields: ['result'],
    example: EXAMPLE_ROOT,
  },
  'logic.switch': {
    fields: {
      value: 'Text to compare.',
      cases:
        'List of {"id","label","operator","value"}. Each id is an output handle, plus "default".',
    },
    outputFields: ['value', 'matched'],
  },
  'logic.merge': { fields: {} },
  'logic.filter': {
    fields: { root: CONDITION_ROOT },
    outputFields: ['passed'],
    example: EXAMPLE_ROOT,
  },
  'logic.stop': {
    fields: {
      outcome: '"success" or "failure".',
      message: 'Required for failure.',
      returns: 'List of {"key","value"} given back to a calling flow.',
    },
    outputFields: ['returns'],
  },
  'action.send': {
    fields: {
      to: '"chat" (reply to the trigger chat) or "custom".',
      recipient: 'Phone number or group address when to is "custom".',
      type: '"text" (default), image, video, document, audio, voice, sticker, location, contact.',
      text: 'Message text, or the caption of a file.',
      url: 'File address for media types.',
      fileName: 'Optional file name.',
      source: 'Sticker only: "url" (default), "trigger" or "quoted".',
      stickerPack: 'Optional.',
      stickerAuthor: 'Optional.',
      latitude: 'Location only.',
      longitude: 'Location only.',
      placeName: 'Location only, optional.',
      contactName: 'Contact only.',
      contactPhone: 'Contact only.',
      sessionId: SESSION,
    },
    outputFields: ['to', 'type', 'sent', 'messageId'],
  },
  'action.react': {
    fields: {
      emoji: 'Required.',
      target: '"trigger" (default) or "custom".',
      messageId: 'Message id when target is "custom".',
      sessionId: SESSION,
    },
    outputFields: ['emoji', 'reacted'],
  },
  'action.mark_read': { fields: { sessionId: SESSION } },
  'action.set_variable': {
    fields: { name: 'Variable name, read as {{vars.name}}.', value: 'Value.' },
    outputFields: ['name', 'value'],
  },
  'action.wait': {
    fields: { seconds: 'Number from 1 to 86400.' },
    outputFields: ['waited'],
  },
  'action.wait_reply': {
    fields: { timeoutSeconds: 'Number. Output handles are "reply" and "noreply".' },
    outputFields: ['replied', 'text', 'messageId'],
  },
  'action.http': {
    fields: {
      method: 'GET, POST, PUT, PATCH or DELETE.',
      url: 'Required.',
      headers: 'List of {"key","value"}.',
      body: 'Text or JSON as text. Ignored for GET.',
      timeoutSeconds: 'Number.',
    },
    outputFields: ['status', 'ok', 'body', 'text'],
  },
  'action.ai': {
    fields: {
      systemPrompt: '',
      userPrompt: 'Required.',
      model: 'Empty uses the workspace model.',
      temperature: '0 to 2.',
      maxTokens: '1 to 4000.',
      historyCount: 'Earlier chat messages to include.',
      timeoutSeconds: '5 to 120.',
      onError: '"fail" or "continue_empty".',
    },
    outputFields: ['text', 'model'],
  },
  'action.memory': {
    fields: {
      operation: '"set" (default), "get" or "delete".',
      key: 'Required.',
      value: 'Value to store.',
      scope: '"chat", "session" or "workspace".',
      shared: 'true shares the value between flows.',
      expiryHours: 'Number.',
      defaultValue: 'Used by get when nothing is stored.',
    },
    outputFields: ['found', 'value', 'stored', 'deleted'],
  },
  'action.run_flow': {
    fields: {
      flowId: 'Id of a published flow that starts with trigger.called.',
      inputs: 'List of {"name","value"}.',
      wait: 'false starts it and continues.',
    },
    outputFields: ['returns'],
  },
  'action.group': {
    fields: {
      operation: GROUP_OPERATIONS.map(([id]) => id).join(', '),
      groupId: 'Group address. Default: the trigger chat.',
      text: 'Text sent with a mention.',
      target: '"quoted" (default), "sender" or "custom".',
      members: 'Phone numbers when target is "custom".',
      requireAdmin: 'true requires the sender to be a group admin.',
      sessionId: SESSION,
    },
    outputFields: ['ok', 'operation', 'groupId', 'count', 'results'],
  },
  'action.tool': {
    fields: {
      tool: FLOW_UTILITIES.map((t) => t.id).join(', '),
      query: 'The input of the tool.',
      option: 'A second choice for some tools.',
      sessionId: SESSION,
    },
    outputFields: ['found', 'text', 'url'],
  },
};

/** The catalogue, for all node types or one. */
export function flowNodeSchema(type?: string) {
  return {
    graph: {
      node: '{"id","type","name","position":{"x","y"},"config":{},"retries"?:0-5,"retryWaitSeconds"?:1-5,"errorBranch"?:boolean}',
      edge: '{"id","source":node id,"sourceHandle":output handle,"target":node id}',
      note: 'A flow has exactly one trigger node. errorBranch adds the output handle "error".',
    },
    references:
      '{{trigger.x}}, {{vars.x}}, {{nodes["Step name"].output.x}}, {{secrets.x}}, {{chat.id}}, {{flow.runId}}, {{error.x}}, {{inputs.x}}. Filters: {{x|lower}}, upper, trim, default("y"), length, json.',
    conditionGroup: {
      shape: '{"op":"and"|"or","not"?:boolean,"items":[...]}. items must not be empty.',
      condition: '{"left":"{{trigger.text}}","operator":"contains","right":"hi","right2"?,"not"?}',
      operators: OPERATORS.map(([id]) => id),
      noRightValue: NO_RIGHT_OPERATORS,
      note: '"between" uses right and right2.',
    },
    nodes: FLOW_NODE_TYPES.filter((t) => !type || t === type).map((t) => {
      const spec = FLOW_SPECS[t];
      const defaults = spec.defaults();
      return {
        type: t,
        label: spec.label,
        help: spec.help,
        isTrigger: isTrigger(t),
        ...DOCS[t],
        defaults,
        outputHandles: handlesOf({
          id: 'x',
          type: t,
          name: spec.label,
          position: { x: 0, y: 0 },
          config: defaults,
        }).map((h) => h.id),
      };
    }),
  };
}
