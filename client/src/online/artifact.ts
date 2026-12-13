/**
 * Online play inside the Claude artifact. There is no server, so:
 * - who's here now comes from the artifact's live room (presence)
 * - seeks and challenges are shared documents in `seeks/`
 * - each live game is one shared document in `live/`, changed only under a
 *   short lock (acquire) and only through the shared rules, so two players
 *   can't overwrite each other
 * - each player keeps their own rating in `ratings/<id>` and their own copy of
 *   finished games in their private `data/users/<id>/` folder
 */
import { Chess } from 'chess.js';
import { DEFAULT_GLICKO, isProvisional, type Glicko } from '../../../shared/glicko2.js';
import { assignColors, type Challenge, type ColorChoice, type LobbyState, type OnlinePerson } from '../../../shared/lobby.js';
import {
  OnlineError,
  abort,
  answerDraw,
  applyMove,
  checkFlag,
  colorOf,
  newOnlineGame,
  offerDraw,
  ratingAfter,
  replay,
  resign,
  type OnlineGame,
} from '../../../shared/online.js';
import { invalidateGamesCache } from '../lib/artifactApi';
import { claudeUse, type ClaudeDb, type ClaudeRoom, type ClaudeUser, type DocRef, type RoomPeer } from '../lib/claude';
import { OnlineActionError, type GameAction, type Me, type OnlineTransport } from './transport';

type SeekDoc = {
  kind: 'quick' | 'challenge';
  byId: string;
  rating: number;
  provisional: boolean;
  to: string | null;
  timeControl: string;
  color: ColorChoice;
  rated: boolean;
  status: Challenge['status'];
  gameId: string | null;
  createdAt: number;
};
type LiveDoc = OnlineGame & { whiteId: string; blackId: string };
type RatingDoc = Glicko & { games: number; processed: string[] };

const CHALLENGE_FRESH_MS = 30 * 60 * 1000;
const QUICK_FRESH_MS = 10 * 60 * 1000;
const TAB = Math.random().toString(36).slice(2, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Ctx = { db: ClaudeDb; user: ClaudeUser; room: ClaudeRoom | null; uid: string };

export class ArtifactTransport implements OnlineTransport {
  readonly kind = 'artifact' as const;
  private ctx: Promise<Ctx | null>;
  private names = new Map<string, string>();
  private startHandlers = new Set<(id: string) => void>();
  private mySeek: { id: string; unsub: () => void } | null = null;
  private finalized = new Set<string>();

  constructor() {
    this.ctx = (async () => {
      const [db, user, room] = await Promise.all([
        claudeUse<ClaudeDb>('db'),
        claudeUse<ClaudeUser>('user'),
        claudeUse<ClaudeRoom>('room'),
      ]);
      const uid = user ? await user.id().catch(() => null) : null;
      if (!db || !user || !uid) return null;
      void room?.presence({ status: 'idle' }).catch(() => {});
      return { db, user, room, uid };
    })();
  }

  private async need(): Promise<Ctx> {
    const ctx = await this.ctx;
    if (!ctx) throw new OnlineActionError('Sign in to Claude to play online.');
    return ctx;
  }

  private async nameOf(ids: string[]): Promise<Map<string, string>> {
    const ctx = await this.ctx;
    const missing = ids.filter((id) => id && !this.names.has(id));
    if (ctx && missing.length) {
      const profiles = await ctx.user.profiles(missing).catch(() => ({}) as Record<string, { name?: string }>);
      for (const id of missing) this.names.set(id, profiles[id]?.name || 'Player');
    }
    return new Map(ids.map((id) => [id, this.names.get(id) ?? 'Player']));
  }

  private async ratingOf(ctx: Ctx, id: string): Promise<RatingDoc> {
    const snap = await ctx.db.doc(`ratings/${id}`).get();
    const d = snap.exists ? (snap.data() as RatingDoc) : null;
    return d ?? { ...DEFAULT_GLICKO, games: 0, processed: [] };
  }

  private setStatus(status: OnlinePerson['status']) {
    void this.ctx.then((ctx) => ctx?.room?.presence({ status }).catch(() => {}));
  }

  async me(): Promise<Me | null> {
    const ctx = await this.ctx;
    if (!ctx) return null;
    const me = await ctx.user.me().catch(() => null);
    return { id: ctx.uid, name: me?.name || 'You' };
  }

  async activeGame() {
    const ctx = await this.ctx;
    if (!ctx) return null;
    const live = ctx.db.collection('live');
    const [w, b] = await Promise.all([live.where('whiteId', '==', ctx.uid).get(), live.where('blackId', '==', ctx.uid).get()]);
    const mine = [...w.docs, ...b.docs].filter((d) => d.exists).map((d) => d.data() as LiveDoc);
    // Finish the bookkeeping for games that ended while this page was closed.
    for (const g of mine) if (g.status !== 'active') void this.finalize(g);
    const active = mine.filter((g) => g.status === 'active').sort((x, y) => y.createdAt - x.createdAt);
    return active[0]?.id ?? null;
  }

  // ------------------------------------------------------------------ lobby

  watchLobby(onChange: (lobby: LobbyState) => void) {
    const unsubs: (() => void)[] = [];
    let cancelled = false;
    void this.ctx.then((ctx) => {
      if (!ctx || cancelled) return;
      let peers: readonly RoomPeer[] = ctx.room?.peers() ?? [];
      let ratings = new Map<string, RatingDoc>();
      let seeks: { id: string; data: SeekDoc }[] = [];

      const render = async () => {
        const now = Date.now();
        const here = new Map<string, OnlinePerson['status']>();
        for (const p of peers) {
          if (p.kind !== 'viewer' || !p.by) continue;
          const status = (p.presence.status as OnlinePerson['status']) ?? 'idle';
          if (!here.has(p.by) || status !== 'idle') here.set(p.by, status);
        }
        const open = seeks.filter(
          ({ data }) =>
            data.kind === 'challenge' &&
            data.status === 'open' &&
            now - data.createdAt < CHALLENGE_FRESH_MS &&
            (data.to === null || data.to === ctx.uid || data.byId === ctx.uid),
        );
        const names = await this.nameOf([...here.keys(), ...open.map((s) => s.data.byId)]);
        const rating = (id: string) => ratings.get(id) ?? { ...DEFAULT_GLICKO, games: 0, processed: [] };
        if (cancelled) return;
        onChange({
          online: [...here.entries()].map(([id, status]) => ({
            id,
            name: names.get(id)!,
            rating: Math.round(rating(id).rating),
            provisional: isProvisional(rating(id).rd),
            status,
          })),
          challenges: open.map(({ id, data }) => this.toChallenge(id, data, names.get(data.byId)!)),
        });
      };

      if (ctx.room) unsubs.push(ctx.room.onPeers((c) => ((peers = c.peers), void render())));
      unsubs.push(
        ctx.db.collection('ratings').onSnapshot((snap) => {
          ratings = new Map(snap.docs.filter((d) => d.exists).map((d) => [d.id, d.data() as RatingDoc]));
          void render();
        }),
      );
      unsubs.push(
        ctx.db
          .collection('seeks')
          .where('status', '==', 'open')
          .onSnapshot((snap) => {
            seeks = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, data: d.data() as SeekDoc }));
            void render();
          }),
      );
      void render();
    });
    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }

  private toChallenge(id: string, d: SeekDoc, name: string): Challenge {
    return {
      id,
      by: { id: d.byId, name, rating: d.rating, provisional: d.provisional },
      to: d.to,
      timeControl: d.timeControl,
      color: d.color,
      rated: d.rated,
      status: d.status,
      gameId: d.gameId,
      createdAt: d.createdAt,
    };
  }

  // ------------------------------------------------------------------ seeking & challenges

  async seek(timeControl: string) {
    const ctx = await this.need();
    const mine = await this.ratingOf(ctx, ctx.uid);
    const here = new Set((ctx.room?.peers() ?? []).map((p) => p.by));
    const snap = await ctx.db.collection('seeks').where('status', '==', 'open').get();
    const now = Date.now();
    const candidates = snap.docs
      .filter((d) => d.exists)
      .map((d) => ({ id: d.id, data: d.data() as SeekDoc }))
      .filter(
        ({ data }) =>
          data.kind === 'quick' &&
          data.timeControl === timeControl &&
          data.byId !== ctx.uid &&
          now - data.createdAt < QUICK_FRESH_MS &&
          // Only pair with someone who has the page open right now.
          (!ctx.room || here.has(data.byId)),
      )
      .sort((a, b) => Math.abs(a.data.rating - mine.rating) - Math.abs(b.data.rating - mine.rating));
    for (const c of candidates) {
      const gameId = await this.claim(ctx, c.id).catch(() => null);
      if (gameId) {
        this.fireStart(gameId);
        return;
      }
    }
    // Nobody waiting: open a seek and wait to be found.
    const ref = ctx.db.collection('seeks').doc();
    const doc: SeekDoc = {
      kind: 'quick',
      byId: ctx.uid,
      rating: Math.round(mine.rating),
      provisional: isProvisional(mine.rd),
      to: null,
      timeControl,
      color: 'random',
      rated: true,
      status: 'open',
      gameId: null,
      createdAt: Date.now(),
    };
    await ref.set(doc);
    this.watchMySeek(ctx, ref.id);
    this.setStatus('seeking');
  }

  async cancelSeek() {
    const ctx = await this.need();
    if (this.mySeek) {
      const ref = ctx.db.doc(`seeks/${this.mySeek.id}`);
      this.mySeek.unsub();
      this.mySeek = null;
      const snap = await ref.get();
      if (snap.exists && (snap.data() as SeekDoc).status === 'open') await ref.set({ ...snap.data(), status: 'cancelled' });
    }
    this.setStatus('idle');
  }

  private watchMySeek(ctx: Ctx, id: string) {
    this.mySeek?.unsub();
    const unsub = ctx.db.doc(`seeks/${id}`).onSnapshot((snap) => {
      if (!snap.exists) return;
      const d = snap.data() as SeekDoc;
      if (d.status === 'accepted' && d.gameId) {
        unsub();
        if (this.mySeek?.id === id) this.mySeek = null;
        this.fireStart(d.gameId);
      } else if (d.status !== 'open') {
        unsub();
        if (this.mySeek?.id === id) this.mySeek = null;
      }
    });
    this.mySeek = { id, unsub };
  }

  /** Takes an open seek under a lock and starts the game. Returns the game id, or null if someone was faster. */
  private async claim(ctx: Ctx, seekId: string): Promise<string | null> {
    const ref = ctx.db.doc(`seeks/${seekId}`);
    const lease = await ref.acquire({ holder: `${ctx.uid}:${TAB}`, ttlMs: 1000 });
    if (!lease.acquired) return null;
    const snap = await ref.get();
    const d = snap.data() as SeekDoc | undefined;
    if (!snap.exists || !d || d.status !== 'open' || d.byId === ctx.uid) return null;
    if (d.to && d.to !== ctx.uid) return null;
    const { whiteId, blackId } = assignColors(d.byId, ctx.uid, d.color);
    const gameId = await this.createGame(ctx, whiteId, blackId, d.timeControl, d.rated);
    await ref.set({ ...d, status: 'accepted', gameId });
    return gameId;
  }

  private async createGame(ctx: Ctx, whiteId: string, blackId: string, timeControl: string, rated: boolean) {
    const [w, b] = await Promise.all([this.ratingOf(ctx, whiteId), this.ratingOf(ctx, blackId)]);
    const glicko = (r: RatingDoc): Glicko => ({ rating: r.rating, rd: r.rd, vol: r.vol });
    const game = newOnlineGame({
      id: crypto.randomUUID(),
      // Names aren't stored: each viewer looks them up.
      white: { id: whiteId, name: '', glicko: glicko(w) },
      black: { id: blackId, name: '', glicko: glicko(b) },
      timeControl,
      rated,
      now: Date.now(),
    });
    const doc: LiveDoc = { ...game, whiteId, blackId };
    await ctx.db.doc(`live/${game.id}`).set(doc as unknown as Record<string, unknown>);
    this.setStatus('playing');
    return game.id;
  }

  private fireStart(gameId: string) {
    this.setStatus('playing');
    this.startHandlers.forEach((h) => h(gameId));
  }

  async createChallenge({ timeControl, color, rated, to }: { timeControl: string; color: ColorChoice; rated: boolean; to?: string | null }) {
    const ctx = await this.need();
    if (to === ctx.uid) throw new OnlineActionError("You can't challenge yourself.");
    const mine = await this.ratingOf(ctx, ctx.uid);
    const ref = ctx.db.collection('seeks').doc();
    const doc: SeekDoc = {
      kind: 'challenge',
      byId: ctx.uid,
      rating: Math.round(mine.rating),
      provisional: isProvisional(mine.rd),
      to: to ?? null,
      timeControl,
      color,
      rated,
      status: 'open',
      gameId: null,
      createdAt: Date.now(),
    };
    await ref.set(doc);
    this.watchMySeek(ctx, ref.id);
    const names = await this.nameOf([ctx.uid]);
    return this.toChallenge(ref.id, doc, names.get(ctx.uid)!);
  }

  async getChallenge(id: string) {
    const ctx = await this.need();
    const snap = await ctx.db.doc(`seeks/${id}`).get();
    if (!snap.exists) throw new OnlineActionError('That challenge has expired.');
    const d = snap.data() as SeekDoc;
    return this.toChallenge(id, d, (await this.nameOf([d.byId])).get(d.byId)!);
  }

  async cancelChallenge(id: string) {
    const ctx = await this.need();
    const ref = ctx.db.doc(`seeks/${id}`);
    const snap = await ref.get();
    if (snap.exists && (snap.data() as SeekDoc).byId === ctx.uid) await ref.set({ ...snap.data(), status: 'cancelled' });
    if (this.mySeek?.id === id) {
      this.mySeek.unsub();
      this.mySeek = null;
    }
  }

  async acceptChallenge(id: string) {
    const ctx = await this.need();
    const gameId = await this.claim(ctx, id);
    if (!gameId) throw new OnlineActionError('That challenge is no longer open.');
    return gameId;
  }

  async declineChallenge(id: string) {
    const ctx = await this.need();
    const ref = ctx.db.doc(`seeks/${id}`);
    const snap = await ref.get();
    if (snap.exists && (snap.data() as SeekDoc).to === ctx.uid) await ref.set({ ...snap.data(), status: 'declined' });
  }

  onGameStart(handler: (gameId: string) => void) {
    this.startHandlers.add(handler);
    return () => void this.startHandlers.delete(handler);
  }

  onIncomingChallenge(handler: (c: Challenge) => void) {
    const seen = new Set<string>();
    let unsub = () => {};
    let cancelled = false;
    void this.ctx.then((ctx) => {
      if (!ctx || cancelled) return;
      unsub = ctx.db
        .collection('seeks')
        .where('to', '==', ctx.uid)
        .onSnapshot(async (snap) => {
          for (const d of snap.docs) {
            const data = d.data() as SeekDoc | undefined;
            if (!d.exists || !data || seen.has(d.id)) continue;
            seen.add(d.id);
            if (data.status !== 'open' || Date.now() - data.createdAt > CHALLENGE_FRESH_MS) continue;
            const names = await this.nameOf([data.byId]);
            handler(this.toChallenge(d.id, data, names.get(data.byId)!));
          }
        });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }

  // ------------------------------------------------------------------ games

  watchGame(id: string, onUpdate: (game: OnlineGame, clockOffset: number) => void, onGone: () => void) {
    let unsub = () => {};
    let cancelled = false;
    let lastVersion = -1;
    void this.ctx.then((ctx) => {
      if (!ctx || cancelled) return onGone();
      unsub = ctx.db.doc(`live/${id}`).onSnapshot(async (snap) => {
        if (!snap.exists) {
          if (!snap.metadata.fromCache) onGone();
          return;
        }
        const d = snap.data() as LiveDoc;
        const names = await this.nameOf([d.whiteId, d.blackId]);
        if (cancelled || d.version < lastVersion) return;
        lastVersion = d.version;
        onUpdate({ ...d, white: { ...d.white, name: names.get(d.whiteId)! }, black: { ...d.black, name: names.get(d.blackId)! } }, 0);
        if (d.status !== 'active') void this.finalize(d);
      });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }

  async act(gameId: string, action: GameAction) {
    const ctx = await this.need();
    const ref = ctx.db.doc(`live/${gameId}`);
    // Locks can't be released, only expire, so keep them as short as the platform allows (1 s)
    // and keep retrying a little longer than that.
    for (let attempt = 0; attempt < 40; attempt++) {
      const lease = await ref.acquire({ holder: `${ctx.uid}:${TAB}`, ttlMs: 1000 });
      if (!lease.acquired) {
        await sleep(80 + Math.random() * 120);
        continue;
      }
      const snap = await ref.get();
      if (!snap.exists) throw new OnlineActionError('That game is gone.');
      const game = snap.data() as LiveDoc;
      const side = colorOf(game, ctx.uid);
      if (!side) throw new OnlineActionError("You're not playing in this game.");
      let next: OnlineGame | null;
      try {
        next = this.compute(game, side, action);
      } catch (err) {
        if (err instanceof OnlineError) throw new OnlineActionError(err.message);
        throw err;
      }
      if (!next) return;
      await this.write(ref, { ...next, whiteId: game.whiteId, blackId: game.blackId });
      if (next.status !== 'active') void this.finalize({ ...next, whiteId: game.whiteId, blackId: game.blackId });
      return;
    }
    throw new OnlineActionError('The game is busy. Try again.');
  }

  private compute(game: OnlineGame, side: 'w' | 'b', action: GameAction): OnlineGame | null {
    const now = Date.now();
    switch (action.type) {
      case 'move':
        return applyMove(game, side, action.uci, now);
      case 'resign':
        return resign(game, side, now);
      case 'abort':
        return abort(game, side, now);
      case 'draw-offer':
        return offerDraw(game, side);
      case 'draw-answer':
        return answerDraw(game, side, action.accept, now);
      case 'flag':
        return checkFlag(game, now);
    }
  }

  private async write(ref: DocRef, doc: LiveDoc) {
    await ref.set(doc as unknown as Record<string, unknown>);
  }

  /** After a game: keep a copy in my own history and update my own rating, once. */
  private async finalize(game: LiveDoc) {
    if (this.finalized.has(game.id) || game.status !== 'over' || !game.result) return;
    this.finalized.add(game.id);
    const ctx = await this.ctx;
    if (!ctx) return;
    const side = colorOf(game, ctx.uid);
    if (!side) return;
    this.setStatus('idle');
    try {
      const historyRef = ctx.db.doc(`data/users/${ctx.uid}/chess/games/${game.id}`);
      const existing = await historyRef.get();
      if (!existing.exists) {
        const chess = replay(game);
        const movetext = new Chess();
        for (const m of chess.history()) movetext.move(m);
        await historyRef.set({
          playerColor: side === 'w' ? 'white' : 'black',
          opponentId: side === 'w' ? game.blackId : game.whiteId,
          engineLevel: null,
          result: game.result,
          termination: game.termination,
          timeControl: game.timeControl,
          moves: movetext.pgn(),
          finalFen: chess.fen(),
          plyCount: game.moves.length,
          endedAt: new Date(game.endedAt ?? Date.now()).toISOString(),
          rated: game.rated,
          ratingDiff: game.ratingDiff ? game.ratingDiff[side === 'w' ? 'white' : 'black'] : null,
        });
        invalidateGamesCache();
      }
      if (game.rated) {
        const ratingRef = ctx.db.doc(`ratings/${ctx.uid}`);
        const current = await this.ratingOf(ctx, ctx.uid);
        if (!current.processed.includes(game.id)) {
          const next = ratingAfter(game, side);
          await ratingRef.set({
            rating: next.rating,
            rd: next.rd,
            vol: next.vol,
            games: current.games + 1,
            processed: [...current.processed.slice(-99), game.id],
          });
        }
      }
    } catch {
      // Best effort: it will be retried the next time this page opens (activeGame()).
      this.finalized.delete(game.id);
    }
  }
}
