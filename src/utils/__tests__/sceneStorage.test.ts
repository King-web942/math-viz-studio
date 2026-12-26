import { describe, expect, it } from 'vitest';
import {
  addBookmarkToList,
  createBookmark,
  exportBookmarksJson,
  mergeImportedBookmarks,
  parseAndValidateImportJson,
  removeBookmarkFromList,
  SCENE_SCHEMA_VERSION,
} from '../sceneStorage';

describe('sceneStorage persistence & strict JSON validation', () => {
  it('supports CRUD operations and lossless JSON export/import round-trip', () => {
    const bm = createBookmark({
      name: '椭圆焦点三角形快照',
      labId: 'conic-eccentricity',
      labTitle: '圆锥曲线统一定义与离心率演化',
      hasFullState: true,
      state: {
        tab: 'free_draw',
        aParam: 3.2,
        bParam: 2.0,
        geometry2d: {
          points: [{ id: 'p1', label: 'P', kind: 'constrained', pos: { x: 3.2, y: 0 } }],
          lines: [],
          measures: [],
        },
      },
    });

    let list = addBookmarkToList([], bm);
    expect(list).toHaveLength(1);

    const exported = exportBookmarksJson(list);
    const parsed = parseAndValidateImportJson(exported);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bookmarks).toHaveLength(1);
      expect(parsed.bookmarks[0].name).toBe('椭圆焦点三角形快照');
      expect(parsed.bookmarks[0].state.aParam).toBe(3.2);
      expect(parsed.bookmarks[0].hasFullState).toBe(true);
    }

    const merged = mergeImportedBookmarks(list, parsed.ok ? parsed.bookmarks : []);
    expect(merged).toHaveLength(1);

    list = removeBookmarkFromList(list, bm.id);
    expect(list).toHaveLength(0);
  });

  it('rejects empty, corrupt, wrong-app, wrong-version, unknown-lab, or bad-state JSON cleanly', () => {
    expect(parseAndValidateImportJson('   ').ok).toBe(false);
    expect(parseAndValidateImportJson('{not valid json').ok).toBe(false);
    expect(parseAndValidateImportJson('[]').ok).toBe(false);

    expect(
      parseAndValidateImportJson(
        JSON.stringify({ app: 'other-app', version: SCENE_SCHEMA_VERSION, bookmarks: [] }),
      ).ok,
    ).toBe(false);

    expect(
      parseAndValidateImportJson(
        JSON.stringify({ app: 'math-viz-studio', version: 99, bookmarks: [] }),
      ).ok,
    ).toBe(false);

    expect(
      parseAndValidateImportJson(
        JSON.stringify({
          app: 'math-viz-studio',
          version: SCENE_SCHEMA_VERSION,
          bookmarks: [
            {
              id: 'b1',
              name: 'bad lab',
              labId: 'non-existent-lab',
              labTitle: '假实验',
              createdAt: '2026-12-25T00:00:00Z',
              hasFullState: true,
              state: {},
            },
          ],
        }),
      ).ok,
    ).toBe(false);

    expect(
      parseAndValidateImportJson(
        JSON.stringify({
          app: 'math-viz-studio',
          version: SCENE_SCHEMA_VERSION,
          bookmarks: [
            {
              id: 'b2',
              name: 'bad state',
              labId: 'conic-eccentricity',
              labTitle: '圆锥曲线',
              createdAt: '2026-12-25T00:00:00Z',
              hasFullState: true,
              state: [1, 2, 3], // array instead of object
            },
          ],
        }),
      ).ok,
    ).toBe(false);
  });
});
