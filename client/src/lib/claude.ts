/**
 * Access to the Claude artifact runtime (`window.claude.use`). Only used by the
 * artifact build; everywhere else every capability resolves to null.
 */
type ClaudeRuntime = { use: (name: string) => Promise<unknown> };

export function claudeUse<T>(name: string): Promise<T | null> {
  const runtime = (window as unknown as { claude?: ClaudeRuntime }).claude;
  if (!runtime || typeof runtime.use !== 'function') return Promise.resolve(null);
  return runtime.use(name).then(
    (ns) => (ns ?? null) as T | null,
    () => null,
  );
}

// ---- Minimal types for the capabilities this app uses ----

export type DocSnapshot = { id: string; exists: boolean; data(): Record<string, unknown> | undefined };
export type QuerySnapshot = { docs: DocSnapshot[]; metadata: { fromCache: boolean } };
export type DocRef = {
  id: string;
  get(): Promise<DocSnapshot>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  collection(path: string): CollectionRef;
};
export type Query = {
  where(field: string, op: string, value: unknown): Query;
  orderBy(field: string, dir?: 'asc' | 'desc'): Query;
  limit(n: number): Query;
  get(): Promise<QuerySnapshot>;
  onSnapshot(next: (snap: QuerySnapshot) => void, error?: (e: { code: string; message: string }) => void): () => void;
};
export type CollectionRef = Query & { path: string; doc(id?: string): DocRef };
export type ClaudeDb = { doc(path: string): DocRef; collection(path: string): CollectionRef };
export type ClaudeUser = {
  id(): Promise<string | null>;
  me(): Promise<{ name?: string } | null>;
  profiles(ids: string[]): Promise<Record<string, { name?: string }>>;
};

/** Rejects if the promise takes longer than `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
