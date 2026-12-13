import { FLOW_UTILITY_IDS } from '@allov/shared';
import { getSettings } from '../settings/settings-store.js';
import { downloadServer } from '../tools/tool-download-server.js';
import { GuardError, guardedRequest } from '../lib/net-guard.js';
import { render } from './flow-resolve.js';
import {
  TOOLS_WITH_EFFECTS,
  ToolError,
  runTool,
  type ToolHttp,
  type ToolName,
} from './flow-tools.js';
import { FlowStepError, type NodeExecutor } from './flow-types.js';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export const toolNode: NodeExecutor = async (_node, config, run) => {
  const name = str(config['tool']) as ToolName;
  if (!FLOW_UTILITY_IDS.includes(name)) {
    throw new FlowStepError('unknown_tool', 'Choose a tool for this step.');
  }
  if (run.mode === 'test_dry' && TOOLS_WITH_EFFECTS.has(name)) {
    return {
      output: { found: false, text: '', url: '' },
      note: 'Test run: this tool changes something outside AllovWapp, so it was not called.',
    };
  }
  const limits = run.services.settings.flows;
  const http: ToolHttp = async (url, init) => {
    try {
      const response = await guardedRequest(url, {
        method: init?.method ?? 'GET',
        headers: { 'User-Agent': 'AllovWapp-Flows', Accept: 'application/json', ...init?.headers },
        body: init?.body,
        timeoutMs: limits.httpTimeoutSeconds * 1000,
        maxBytes: limits.httpMaxResponseKb * 1024,
        requireHttps: false,
        maxRedirects: 3,
      });
      const raw = response.body.toString('utf8');
      let body: unknown = raw;
      try {
        body = JSON.parse(raw);
      } catch {
        /* Plain text stays text. */
      }
      return { status: response.status, body };
    } catch (err) {
      if (err instanceof GuardError) {
        throw new ToolError(
          `http_${err.code}`,
          err.message,
          err.code === 'timeout' || err.code === 'network',
        );
      }
      throw err;
    }
  };
  try {
    const output = await runTool(
      name,
      {
        query: render(str(config['query']), run),
        option: render(str(config['option']), run).trim(),
      },
      http,
      name === 'download'
        ? await downloadServer(getSettings(run.services.ctx), run.workspaceId)
        : null,
    );
    return { output };
  } catch (err) {
    if (err instanceof ToolError) {
      throw new FlowStepError(err.code, err.message, err.retryable);
    }
    throw err;
  }
};
