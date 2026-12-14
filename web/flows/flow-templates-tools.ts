import type { FlowGraph, FlowNode } from '@allov/shared';
import { edge } from './flow-template-edge';
import type { FlowTemplate } from './flow-templates';

/** Command style flows. Each one starts when a message begins with its command. */
const trigger = (mode: 'equals' | 'starts_with', value: string): FlowNode => ({
  id: 'trigger',
  type: 'trigger.message',
  name: 'Command',
  position: { x: 0, y: 0 },
  config: { chatType: 'any', senders: [], mode, value },
});

const sendText = (id: string, name: string, text: string, y: number, x = 0): FlowNode => ({
  id,
  type: 'action.send',
  name,
  position: { x, y },
  config: { to: 'chat', recipient: '', type: 'text', text },
});

const tool = (id: string, name: string, toolId: string, query: string, option = ''): FlowNode => ({
  id,
  type: 'action.tool',
  name,
  position: { x: 0, y: 160 },
  errorBranch: false,
  retries: 1,
  config: { tool: toolId, query, option },
});

/** Tool, then one text answer. The tool always has text, also when it found nothing. */
const textTool = (
  id: string,
  name: string,
  description: string,
  command: string,
  toolId: string,
): FlowTemplate => ({
  id,
  name,
  description,
  graph: {
    nodes: [
      trigger('starts_with', command),
      tool('tool', 'Look up', toolId, '{{trigger.args}}'),
      sendText('send', 'Send answer', '{{nodes["Look up"].output.text}}', 320),
    ],
    edges: [edge('e1', 'trigger', 'tool'), edge('e2', 'tool', 'send')],
  } satisfies FlowGraph,
});

/** Tool, then the picture when something was found and a short text when not. */
const pictureTool = (
  id: string,
  name: string,
  description: string,
  command: string,
  toolId: string,
  option = '',
): FlowTemplate => ({
  id,
  name,
  description,
  graph: {
    nodes: [
      trigger('starts_with', command),
      tool('tool', 'Look up', toolId, '{{trigger.args}}', option),
      {
        id: 'check',
        type: 'logic.if',
        name: 'Found one',
        position: { x: 0, y: 320 },
        config: {
          root: {
            op: 'and',
            items: [{ left: '{{nodes["Look up"].output.found}}', operator: 'is_true' }],
          },
        },
      },
      {
        id: 'picture',
        type: 'action.send',
        name: 'Send picture',
        position: { x: -160, y: 480 },
        config: {
          to: 'chat',
          recipient: '',
          type: 'image',
          text: '{{nodes["Look up"].output.text}}',
          url: '{{nodes["Look up"].output.url}}',
        },
      },
      sendText('none', 'Send not found', '{{nodes["Look up"].output.text}}', 480, 180),
    ],
    edges: [
      edge('e1', 'trigger', 'tool'),
      edge('e2', 'tool', 'check'),
      edge('e3', 'check', 'picture', 'true'),
      edge('e4', 'check', 'none', 'false'),
    ],
  } satisfies FlowGraph,
});

/** The tool sends its own result. Its text is sent only when it could not make one. */
const chatTool = (
  id: string,
  name: string,
  description: string,
  command: string,
  toolId: string,
  option = '',
): FlowTemplate => ({
  id,
  name,
  description,
  graph: {
    nodes: [
      trigger('starts_with', command),
      tool('tool', 'Make it', toolId, '{{trigger.args}}', option),
      {
        id: 'check',
        type: 'logic.if',
        name: 'Was made',
        position: { x: 0, y: 320 },
        config: {
          root: {
            op: 'and',
            items: [{ left: '{{nodes["Make it"].output.found}}', operator: 'is_true' }],
          },
        },
      },
      sendText('why', 'Explain', '{{nodes["Make it"].output.text}}', 480),
    ],
    edges: [
      edge('e1', 'trigger', 'tool'),
      edge('e2', 'tool', 'check'),
      edge('e3', 'check', 'why', 'false'),
    ],
  } satisfies FlowGraph,
});

export const TOOL_TEMPLATES: FlowTemplate[] = [
  {
    id: 'sticker-maker',
    name: 'Sticker maker',
    description:
      'Reply to a picture, GIF or short video with .sticker and get it back as a sticker.',
    graph: {
      nodes: [
        trigger('equals', '.sticker'),
        {
          id: 'sticker',
          type: 'action.send',
          name: 'Send sticker',
          position: { x: 0, y: 160 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'sticker',
            source: 'quoted',
            stickerPack: '',
            stickerAuthor: '',
          },
        },
      ],
      edges: [edge('e1', 'trigger', 'sticker')],
    },
  },
  {
    id: 'tag-everyone',
    name: 'Tag everyone',
    description:
      'An admin writes .tagall and a message in a group, and everyone is mentioned in one message.',
    graph: {
      nodes: [
        {
          ...trigger('starts_with', '.tagall'),
          config: { chatType: 'group', senders: [], mode: 'starts_with', value: '.tagall' },
        },
        {
          id: 'tag',
          type: 'action.group',
          name: 'Mention everyone',
          position: { x: 0, y: 160 },
          config: {
            operation: 'tag_all',
            groupId: '',
            text: '{{trigger.args}}',
            target: 'quoted',
            members: '',
            requireAdmin: true,
          },
        },
      ],
      edges: [edge('e1', 'trigger', 'tag')],
    },
  },
  {
    id: 'remove-member',
    name: 'Remove a member',
    description:
      'An admin replies to a member with .ban and the member is removed. The linked number must be an admin.',
    graph: {
      nodes: [
        {
          ...trigger('equals', '.ban'),
          config: { chatType: 'group', senders: [], mode: 'equals', value: '.ban' },
        },
        {
          id: 'remove',
          type: 'action.group',
          name: 'Remove member',
          position: { x: 0, y: 160 },
          errorBranch: true,
          config: {
            operation: 'remove',
            groupId: '',
            text: '',
            target: 'quoted',
            members: '',
            requireAdmin: true,
          },
        },
        sendText('done', 'Confirm', 'Removed.', 320, -140),
        sendText('failed', 'Explain', 'That did not work. {{error.message}}', 320, 160),
      ],
      edges: [
        edge('e1', 'trigger', 'remove'),
        edge('e2', 'remove', 'done'),
        edge('e3', 'remove', 'failed', 'error'),
      ],
    },
  },
  textTool(
    'short-link',
    'Short links',
    'Write .shorten and a web address and get a short link back.',
    '.shorten',
    'shorten',
  ),
  textTool(
    'song-lyrics',
    'Song lyrics',
    'Write .lyrics and a song name and get the words back.',
    '.lyrics',
    'lyrics',
  ),
  textTool(
    'movie-info',
    'Movie info',
    'Write .imdb and a title and get the year, cast and IMDb link back.',
    '.imdb',
    'imdb',
  ),
  pictureTool(
    'wallpaper',
    'Wallpapers',
    'Write .wp and a topic and get a wallpaper back.',
    '.wp',
    'wallpaper',
  ),
  pictureTool(
    'site-screenshot',
    'Website screenshots',
    'Write .ss and a web address and get a picture of the page back.',
    '.ss',
    'screenshot',
  ),
  {
    id: 'media-download',
    name: 'Video downloader',
    description: 'Write .dl and a TikTok, Instagram or YouTube link and get the video back.',
    graph: {
      nodes: [
        trigger('starts_with', '.dl'),
        {
          ...tool('tool', 'Look up', 'download', '{{trigger.args}}'),
          errorBranch: true,
        },
        {
          id: 'check',
          type: 'logic.if',
          name: 'Found one',
          position: { x: -120, y: 320 },
          config: {
            root: {
              op: 'and',
              items: [{ left: '{{nodes["Look up"].output.found}}', operator: 'is_true' }],
            },
          },
        },
        {
          id: 'video',
          type: 'action.send',
          name: 'Send video',
          position: { x: -280, y: 480 },
          config: {
            to: 'chat',
            recipient: '',
            type: 'video',
            text: '',
            url: '{{nodes["Look up"].output.url}}',
          },
        },
        sendText('none', 'Send not found', '{{nodes["Look up"].output.text}}', 480, 40),
        sendText('failed', 'Explain', 'That could not be downloaded. {{error.message}}', 320, 180),
      ],
      edges: [
        edge('e1', 'trigger', 'tool'),
        edge('e2', 'tool', 'check'),
        edge('e3', 'check', 'video', 'true'),
        edge('e4', 'check', 'none', 'false'),
        edge('e5', 'tool', 'failed', 'error'),
      ],
    },
  },
  chatTool(
    'text-to-sticker',
    'Text to sticker',
    'Write .ttp and some words, or reply to a message with .ttp, and get a sticker.',
    '.ttp',
    'text_sticker',
  ),
  chatTool(
    'quote-sticker',
    'Quote sticker',
    'Reply to a message with .q to turn it into a sticker with the name of who wrote it.',
    '.q',
    'text_sticker',
    'quote',
  ),
  chatTool(
    'smooth-video',
    'Smooth a video',
    'Reply to a short video with .smooth. Turn on video effects in Settings, Tools first.',
    '.smooth',
    'smooth_video',
  ),
  chatTool(
    'slow-motion',
    'Slow motion',
    'Reply to a short video with .slowmo. Turn on video effects in Settings, Tools first.',
    '.slowmo',
    'slow_motion',
  ),
];
