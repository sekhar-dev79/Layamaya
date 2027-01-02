import { AUDIO_TOOL_LIST, toolPath } from './audioTools';

/**
 * Title and description of every public page. Used in the browser tab, and written into the
 * built HTML so search engines and link previews see them (see vite.config.ts).
 */
export interface PageInfo {
  path: string;
  title: string;
  description: string;
}

const HOME: PageInfo = {
  path: '/',
  title: 'Layamaya: music videos and audio tools in your browser',
  description:
    'Turn a song into a moving video for Reels, Shorts or YouTube, make karaoke tracks, and clean or cut audio. It runs on your device, with no sign-up.',
};

/** Pages search engines should list */
export const PUBLIC_PAGES: PageInfo[] = [
  HOME,
  { path: '/tools', title: 'Audio tools', description: `${AUDIO_TOOL_LIST.length} tools to cut, clean, mix and convert audio, and to make karaoke. Your files stay on your device.` },
  ...AUDIO_TOOL_LIST.map((t) => ({
    path: toolPath(t.id),
    title: `${t.title} online`,
    description: `${t.shortDesc} Works in your browser. Your files are never uploaded.`,
  })),
  { path: '/gallery', title: 'Music visualizer styles', description: 'Pick from visualizer styles that move with your song, from bars and waves to peacock feathers and 3D scenes.' },
  { path: '/templates', title: 'Music video templates', description: 'Ready-made looks for Reels, Shorts, Status and YouTube. Add your song and export.' },
  { path: '/help', title: 'Help', description: 'How to go from a song to a finished video, and answers to common questions.' },
  { path: '/privacy', title: 'Privacy', description: 'What Layamaya stores, where it stores it, and which services your browser contacts.' },
  { path: '/terms', title: 'Terms of use', description: 'The rules for using Layamaya and for the music you bring.' },
  { path: '/credits', title: 'Credits', description: 'The open-source software and AI models that Layamaya is built on.' },
];

const PRIVATE_TITLES: Record<string, string> = {
  '/studio': 'Studio',
  '/library': 'Songs',
  '/projects': 'My projects',
  '/presets': 'Colors and presets',
  '/exports': 'Exports',
  '/settings': 'Settings',
  '/feedback': 'Send feedback',
};

export function pageInfo(path: string): PageInfo {
  const clean = path.replace(/\/+$/, '') || '/';
  return PUBLIC_PAGES.find((p) => p.path === clean) ?? { ...HOME, path: clean, title: PRIVATE_TITLES[clean] ?? 'Page not found' };
}

export const fullTitle = (page: PageInfo) => (page.path === '/' ? page.title : `${page.title} | Layamaya`);

/**
 * Links from before pages had their own address: /#/studio and /tools?tool=vocal-eq.
 * Returns where such a link leads now, or null when the address is already a current one.
 */
export function currentAddress(pathname: string, search: string, hash: string): string | null {
  let path = pathname;
  let query = search;
  const old = /^#(\/[^?]*)(\?.*)?$/.exec(hash);
  // A second slash would lead to another website
  if (old) [path, query] = [old[1].replace(/^\/+/, '/'), old[2] ?? ''];
  const id = new URLSearchParams(query).get('tool');
  if (path === '/tools' && id) return AUDIO_TOOL_LIST.some((t) => t.id === id) ? toolPath(id) : '/tools';
  return old ? path + query : null;
}
