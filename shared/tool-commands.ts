/** Tools that can be switched on and used with the command marker, for example "!!short". */
export const TOOL_COMMANDS = [
  {
    tool: 'download',
    cmd: 'dl',
    label: 'Video downloader',
    example: 'https://youtu.be/VIDEO',
    description: 'Sends the video behind a TikTok, Instagram or YouTube link.',
  },
  {
    tool: 'shorten',
    cmd: 'short',
    label: 'Link shortener',
    example: 'https://example.com/long/page',
    description: 'Makes a long link short.',
  },
  {
    tool: 'lyrics',
    cmd: 'lyrics',
    label: 'Lyrics',
    example: 'song name',
    description: 'Finds the words of a song.',
  },
  {
    tool: 'imdb',
    cmd: 'movie',
    label: 'Movie info',
    example: 'Inception',
    description: 'Looks up a film or series.',
  },
  {
    tool: 'wallpaper',
    cmd: 'wall',
    label: 'Wallpapers',
    example: 'mountains',
    description: 'Sends a wallpaper.',
  },
  {
    tool: 'avatar',
    cmd: 'avatar',
    label: 'Avatar',
    example: 'Sam',
    description: 'Draws an avatar from a name.',
  },
  {
    tool: 'screenshot',
    cmd: 'ss',
    label: 'Website screenshot',
    example: 'https://example.com',
    description: 'Sends a picture of a web page.',
  },
] as const;
