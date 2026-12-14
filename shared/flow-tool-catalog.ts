/** The utilities of the Tool step and the operations of the Group step, shared by editor and worker. */

export interface FlowToolInfo {
  id: string;
  label: string;
  help: string;
  /** What the "Input" field holds for this tool. */
  inputLabel: string;
  inputHelp: string;
  /** A second choice, for tools that have one. */
  optionLabel?: string;
  options?: Array<[value: string, label: string]>;
}

export const FLOW_UTILITIES: readonly FlowToolInfo[] = [
  {
    id: 'shorten',
    label: 'Shorten a link',
    help: 'Makes a short link. Answers with the short link in text.',
    inputLabel: 'Web address',
    inputHelp: 'For example {{trigger.args}}, the text after the command.',
  },
  {
    id: 'lyrics',
    label: 'Song lyrics',
    help: 'Finds the lyrics of a song. Answers with the title, artist and words in text.',
    inputLabel: 'Song and artist',
    inputHelp: 'For example Starboy The Weeknd.',
  },
  {
    id: 'imdb',
    label: 'Movie or series info',
    help: 'Finds a title on IMDb. Answers with a summary in text and the poster in url.',
    inputLabel: 'Title',
    inputHelp: 'For example Inception.',
  },
  {
    id: 'wallpaper',
    label: 'Wallpaper',
    help: 'Finds a wallpaper. Answers with the picture in url.',
    inputLabel: 'What it should show',
    inputHelp: 'For example mountains at night.',
    optionLabel: 'Shape',
    options: [
      ['', 'Any'],
      ['mobile', 'Phone (tall)'],
    ],
  },
  {
    id: 'avatar',
    label: 'Random avatar',
    help: 'Makes a cartoon avatar picture. Answers with the picture in url.',
    inputLabel: 'Seed (optional)',
    inputHelp: 'The same seed gives the same avatar. Leave empty for a random one.',
    optionLabel: 'Style',
    options: [
      ['', 'Random'],
      ['adventurer', 'Adventurer'],
      ['avataaars', 'Avataaars'],
      ['big-smile', 'Big smile'],
      ['bottts', 'Robots'],
      ['croodles', 'Croodles'],
      ['micah', 'Micah'],
    ],
  },
  {
    id: 'screenshot',
    label: 'Website screenshot',
    help: 'Takes a picture of a web page. Answers with the picture in url.',
    inputLabel: 'Web address',
    inputHelp: 'For example example.com.',
  },
  {
    id: 'download',
    label: 'Download a video or audio',
    help: 'Gets a file from a social media link through your download server (Settings, Tools). Answers with the file in url.',
    inputLabel: 'Link to the video or post',
    inputHelp: 'For example {{trigger.args}}.',
    optionLabel: 'Get',
    options: [
      ['', 'Video'],
      ['audio', 'Audio only'],
    ],
  },
  {
    id: 'text_sticker',
    label: 'Text to sticker',
    help: 'Turns text into a sticker and sends it to the chat. With no text it uses the replied message.',
    inputLabel: 'Text (optional)',
    inputHelp: 'For example {{trigger.args}}.',
    optionLabel: 'Look',
    options: [
      ['', 'Large words'],
      ['quote', 'Quote bubble with the name'],
    ],
  },
  {
    id: 'smooth_video',
    label: 'Smooth a video',
    help: 'Makes a short video (15 seconds at most) smoother and sends it to the chat. Turn on video effects in Settings, Tools.',
    inputLabel: 'Not used',
    inputHelp: 'Reply to a video with the command.',
  },
  {
    id: 'slow_motion',
    label: 'Slow motion video',
    help: 'Slows a short video (15 seconds at most) and sends it to the chat without sound. Turn on video effects in Settings, Tools.',
    inputLabel: 'Not used',
    inputHelp: 'Reply to a video with the command.',
  },
];

export const FLOW_UTILITY_IDS: readonly string[] = FLOW_UTILITIES.map((t) => t.id);

export const GROUP_OPERATIONS = [
  ['tag_all', 'Mention everyone'],
  ['tag_admins', 'Mention the admins'],
  ['add', 'Add a member'],
  ['remove', 'Remove a member'],
  ['promote', 'Make a member admin'],
  ['demote', 'Remove admin rights'],
  ['lock', 'Only admins can write'],
  ['unlock', 'Everyone can write'],
] as const;
export type GroupOperation = (typeof GROUP_OPERATIONS)[number][0];
