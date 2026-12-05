import type { FlowGraph } from '@allov/shared';
import { CORE_TEMPLATES } from './flow-templates-core';
import { MORE_TEMPLATES } from './flow-templates-more';

export interface FlowTemplate {
  id: string;
  name: string;
  description: string;
  graph: FlowGraph;
}

export const FLOW_TEMPLATES: FlowTemplate[] = [...CORE_TEMPLATES, ...MORE_TEMPLATES];
