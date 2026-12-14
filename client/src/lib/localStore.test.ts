import { beforeEach, describe, expect, it, vi } from 'vitest';

// A minimal localStorage for Node.
class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  keys() {
    return [...this.data.keys()];
  }
}

let storage: MemoryStorage;
async function freshStore() {
  storage = new MemoryStorage();
  vi.stubGlobal('localStorage', storage);
  vi.resetModules();
  return import('./localStore');
}

const game = (id: string) => ({
  id,
  playerColor: 'white' as const,
  engineLevel: 3,
  result: '1-0' as const,
  termination: 'checkmate' as const,
  timeControl: 'none',
  moves: '1. e4 e5',
  finalFen: '',
  plyCount: 2,
  endedAt: new Date().toISOString(),
});

describe('local players', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('starts with one player and moves data from before profiles into it', async () => {
    storage = new MemoryStorage();
    storage.setItem('knightly.profile', JSON.stringify({ username: 'Mia', createdAt: '2026-12-01T00:00:00Z' }));
    storage.setItem('knightly.games', JSON.stringify([game('old')]));
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();
    const s = await import('./localStore');
    expect(s.listProfiles()).toHaveLength(1);
    expect(s.localProfile().username).toBe('Mia');
    expect(s.localGames().map((g) => g.id)).toEqual(['old']);
    expect(storage.keys()).not.toContain('knightly.games');
  });

  it('names a brand-new first player "Player 1"', async () => {
    const s = await freshStore();
    expect(s.localProfile().username).toBe('Player 1');
  });

  it('keeps each player’s games and puzzles separate', async () => {
    const s = await freshStore();
    const first = s.localProfile();
    s.addLocalGame(game('g1'));
    const sam = s.createProfile('Sam');
    expect(s.localProfile().id).toBe(sam.id); // a new player starts playing
    expect(s.localGames()).toEqual([]);
    s.addLocalGame(game('g2'));
    s.setLocalPuzzleProfile({ rating: 1700, rd: 200, vol: 0.06, solved: ['a'], attempted: ['a'] });
    s.switchProfile(first.id);
    expect(s.localGames().map((g) => g.id)).toEqual(['g1']);
    expect(s.localPuzzleProfile().rating).toBe(1500);
    expect(s.localGames(sam.id).map((g) => g.id)).toEqual(['g2']);
  });

  it('checks names and renames', async () => {
    const s = await freshStore();
    s.createProfile('Sam');
    expect(() => s.createProfile('sam')).toThrow('already has that name');
    expect(() => s.createProfile('')).toThrow('1 to 20');
    expect(() => s.createProfile('<script>')).toThrow('letters, numbers');
    expect(s.setLocalUsername('Sam the Rook').username).toBe('Sam the Rook');
    expect(s.checkName('José')).toBeNull();
  });

  it('removes a player and their data, but never the last one', async () => {
    const s = await freshStore();
    const first = s.localProfile();
    const sam = s.createProfile('Sam');
    s.addLocalGame(game('g'));
    s.removeProfile(sam.id);
    expect(s.listProfiles().map((p) => p.id)).toEqual([first.id]);
    expect(s.localProfile().id).toBe(first.id);
    expect(s.localGames(sam.id)).toEqual([]);
    expect(() => s.removeProfile(first.id)).toThrow('at least one player');
  });
});
