import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { messages } from '../db/schema.js';
import { GuardError, guardedRequest } from '../lib/net-guard.js';
import { render } from './flow-resolve.js';
import { FlowStepError, type NodeExecutor } from './flow-types.js';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function endpoint(base: string): string {
  const clean = base.replace(/\/+$/, '');
  return /\/chat\/completions$/.test(clean) ? clean : `${clean}/chat/completions`;
}

export const aiNode: NodeExecutor = async (_node, config, run) => {
  const { settings, ctx } = run.services;
  const ai = settings.ai;
  const key = run.services.aiKey;
  const fail = (code: string, message: string, retryable = false, hint: string | null = null) => {
    if (config['onError'] === 'continue_empty') return null;
    throw new FlowStepError(code, message, retryable, hint);
  };
  if (!ai.baseUrl) {
    fail('ai_not_configured', 'No AI endpoint is set up.', false, 'Add one in Settings, AI.');
    return {
      output: { text: '', failed: true },
      note: 'No AI endpoint is set up. Continued with empty text.',
    };
  }
  const model = str(config['model']) || ai.model;
  if (!model) {
    fail(
      'ai_no_model',
      'No AI model is chosen.',
      false,
      'Pick a model in the step or in Settings, AI.',
    );
    return {
      output: { text: '', failed: true },
      note: 'No model chosen. Continued with empty text.',
    };
  }
  const prompt = render(str(config['userPrompt']), run);
  const system = render(str(config['systemPrompt']), run);
  const history = Math.min(
    Math.max(Number(config['historyCount']) || 0, 0),
    settings.flows.maxAiHistory,
  );
  const chat: Array<{ role: string; content: string }> = [];
  if (system) chat.push({ role: 'system', content: system });
  if (history > 0 && run.trigger.sessionId && run.trigger.chatId) {
    const rows = await ctx.database.db
      .select({ direction: messages.direction, text: messages.text, id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.sessionId, run.trigger.sessionId),
          eq(messages.chatId, run.trigger.chatId),
          isNotNull(messages.text),
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(history + 1);
    const current = String(run.trigger.data['messageId'] ?? '');
    for (const row of rows
      .filter((r) => r.id !== current)
      .slice(0, history)
      .reverse()) {
      chat.push({
        role: row.direction === 'inbound' ? 'user' : 'assistant',
        content: (row.text ?? '').slice(0, 2000),
      });
    }
  }
  chat.push({ role: 'user', content: prompt });

  const timeoutMs = Math.min(Math.max(Number(config['timeoutSeconds']) || 30, 5), 120) * 1000;
  try {
    const response = await guardedRequest(endpoint(ai.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: chat,
        temperature: Math.min(Math.max(Number(config['temperature']) || 0.7, 0), 2),
        max_tokens: Math.min(Math.max(Number(config['maxTokens']) || 400, 1), 4000),
      }),
      timeoutMs,
      maxBytes: 512 * 1024,
      requireHttps: false,
      maxRedirects: 0,
      allowPrivate: ai.allowPrivateNetwork,
    });
    if (response.status >= 400) {
      const hint =
        response.status === 401 || response.status === 403
          ? 'The AI endpoint refused the key. Check it in Settings, AI.'
          : response.status === 404
            ? 'The AI endpoint or model was not found. Check the address and model name.'
            : null;
      const result = fail(
        `ai_${response.status}`,
        `The AI endpoint answered ${response.status}.`,
        response.status === 429 || response.status >= 500,
        hint,
      );
      if (result === null)
        return {
          output: { text: '', failed: true },
          note: `The AI endpoint answered ${response.status}. Continued with empty text.`,
        };
    }
    const body = JSON.parse(response.body.toString('utf8')) as {
      choices?: Array<{ message?: { content?: unknown } }>;
      usage?: unknown;
    };
    const text =
      typeof body.choices?.[0]?.message?.content === 'string'
        ? body.choices[0].message.content.trim()
        : '';
    if (!text) {
      const result = fail('ai_empty', 'The AI endpoint returned no text.', true);
      if (result === null)
        return {
          output: { text: '', failed: true },
          note: 'The AI endpoint returned no text. Continued with empty text.',
        };
    }
    return { output: { text, model, usage: body.usage ?? null } };
  } catch (err) {
    if (err instanceof FlowStepError) throw err;
    if (err instanceof GuardError) {
      if (config['onError'] === 'continue_empty') {
        return {
          output: { text: '', failed: true },
          note: `${err.message} Continued with empty text.`,
        };
      }
      throw new FlowStepError(
        `ai_${err.code}`,
        err.message,
        err.code === 'timeout' || err.code === 'network',
      );
    }
    if (config['onError'] === 'continue_empty') {
      return {
        output: { text: '', failed: true },
        note: 'The answer could not be read. Continued with empty text.',
      };
    }
    throw new FlowStepError(
      'ai_bad_answer',
      'The AI endpoint sent an answer that could not be read.',
    );
  }
};
