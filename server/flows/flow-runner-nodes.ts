import { type FlowNodeType } from '@allov/shared';
import { aiNode } from './flow-node-ai.js';
import {
  filterNode,
  ifNode,
  mergeNode,
  runFlowNode,
  setVariableNode,
  stopNode,
  switchNode,
  triggerNode,
  waitNode,
  waitReplyNode,
} from './flow-node-core.js';
import { groupNode } from './flow-node-group.js';
import { httpNode } from './flow-node-http.js';
import { memoryNode } from './flow-node-memory.js';
import { toolNode } from './flow-node-tool.js';
import { markReadNode, reactNode, sendNode } from './flow-node-send.js';
import type { NodeExecutor } from './flow-types.js';

export const EXECUTORS: Record<FlowNodeType, NodeExecutor> = {
  'trigger.message': triggerNode,
  'trigger.webhook': triggerNode,
  'trigger.schedule': triggerNode,
  'trigger.session_status': triggerNode,
  'trigger.status_received': triggerNode,
  'trigger.error': triggerNode,
  'trigger.called': triggerNode,
  'logic.if': ifNode,
  'logic.switch': switchNode,
  'logic.merge': mergeNode,
  'logic.filter': filterNode,
  'logic.stop': stopNode,
  'action.send': sendNode,
  'action.react': reactNode,
  'action.mark_read': markReadNode,
  'action.set_variable': setVariableNode,
  'action.wait': waitNode,
  'action.wait_reply': waitReplyNode,
  'action.http': httpNode,
  'action.ai': aiNode,
  'action.memory': memoryNode,
  'action.run_flow': runFlowNode,
  'action.group': groupNode,
  'action.tool': toolNode,
};

const OUTPUT_CAP = 4096;

/** What is stored for a step: the value, or a clipped preview when it is large. */
export function clip(value: unknown): unknown {
  try {
    const text = JSON.stringify(value ?? null);
    if (text.length <= OUTPUT_CAP) return value ?? null;
    return { truncated: true, preview: text.slice(0, 2000) };
  } catch {
    return null;
  }
}
