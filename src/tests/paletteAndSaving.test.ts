import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rankItems, type PaletteItem } from '@/components/layout/paletteItems';

const store = vi.hoisted(() => ({
  rows: new Map<string, { id: string; updatedAt: number }>(),
  delay: Promise.resolve() as Promise<unknown>,
  fail: false,
  last: '',
}));

vi.mock('@/services/storage/db', async (original) => ({
  ...(await original<typeof import('@/services/storage/db')>()),
  setLastActiveProjectId: vi.fn(async (id: string) => {
    store.last = id;
  }),
  db: {
    projects: {
      put: async (p: { id: string; updatedAt: number }) => {
        await store.delay;
        if (store.fail) throw new Error('QuotaExceededError');
        store.rows.set(p.id, p);
      },
      get: async (id: string) => store.rows.get(id),
      delete: async (id: string) => void store.rows.delete(id),
      orderBy: () => ({ reverse: () => ({ toArray: async () => [...store.rows.values()].sort((a, b) => b.updatedAt - a.updatedAt) }) }),
    },
  },
}));

const { useProjectStore } = await import('@/stores/useProjectStore');
const { createDefaultProject } = await import('@/templates/builtinTemplates');

const item = (title: string, group = 'Styles', extra: Partial<PaletteItem> = {}): PaletteItem => ({ id: `${group}:${title}`, title, group, run: () => {}, ...extra });

describe('quick search', () => {
  const items = [
    item('Trim Audio', 'Audio tools', { words: 'cut shorten' }),
    item('Peacock Feathers', 'Styles'),
    item('Peacock Dance', 'Templates'),
    item('Cinematic Gold', 'Video colors', { words: 'theme palette' }),
    item('Volume', 'Audio tools', { words: 'louder quiet' }),
    item('Café Lofi', 'Songs'),
  ];
  const titles = (q: string) => rankItems(items, q, 6).map((i) => i.title);

  it('finds by title, by other words, without accents and in any order', () => {
    expect(titles('trim')[0]).toBe('Trim Audio');
    expect(titles('cut')).toEqual(['Trim Audio']);
    expect(titles('cafe')).toEqual(['Café Lofi']);
    expect(titles('dance peacock')).toEqual(['Peacock Dance']);
    expect(titles('open the trim')).toEqual(['Trim Audio']);
  });

  it('keeps groups together, limits them, and finds nothing for nonsense', () => {
    expect(titles('peacock')).toHaveLength(2);
    expect(titles('zzzz')).toEqual([]);
    expect(titles('   ')).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => item(`Bars ${i}`));
    expect(rankItems([...many, item('Bars Tool', 'Audio tools')], 'bars', 6)).toHaveLength(7);
    const groups = rankItems([...many, item('Bars Tool', 'Audio tools')], 'bars', 6).map((i) => i.group);
    expect(groups.filter((g, i) => g !== groups[i - 1])).toHaveLength(2);
  });
});

describe('saving projects', () => {
  beforeEach(() => {
    store.rows.clear();
    store.delay = Promise.resolve();
    store.fail = false;
    useProjectStore.setState({ project: createDefaultProject(), dirty: false, savedProjects: [] });
  });

  it('keeps an edit made while the project is being written', async () => {
    const s = useProjectStore.getState();
    s.renameProject('First');
    let release = () => {};
    store.delay = new Promise<void>((r) => (release = r));
    const saving = s.saveCurrentProject();
    s.renameProject('Second');
    release();
    await saving;
    expect(useProjectStore.getState().project.name).toBe('Second');
    expect(useProjectStore.getState().dirty).toBe(true);
  });

  it('saves unsaved edits before another project opens', async () => {
    const other = createDefaultProject();
    store.rows.set(other.id, other);
    const s = useProjectStore.getState();
    const id = s.project.id;
    s.renameProject('Not yet saved');
    await s.openProjectById(other.id);
    expect(useProjectStore.getState().project.id).toBe(other.id);
    expect(store.rows.get(id)).toMatchObject({ name: 'Not yet saved' });
    expect(store.last).toBe(other.id);
  });

  it('stays marked as unsaved when the browser refuses to store it', async () => {
    store.fail = true;
    const s = useProjectStore.getState();
    s.renameProject('Precious');
    await expect(s.saveCurrentProject()).rejects.toThrow();
    expect(useProjectStore.getState().dirty).toBe(true);
    s.newProject();
    await new Promise((r) => setTimeout(r, 10));
    expect(useProjectStore.getState().dirty).toBe(true);
  });
});
