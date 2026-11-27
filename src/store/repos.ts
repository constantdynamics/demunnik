/**
 * Repository interfaces over the database, so stores and features never talk
 * to IndexedDB directly (and Fase 2 can extend them).
 */
import { BUILTIN_SONGS } from '../content/songs';
import { markBestOfDay, takesToCleanUp } from '../domain/progress';
import type { Progress, Settings, Song, Take, VoiceProfile } from '../domain/types';
import { clock } from '../lib/clock';
import { db, type StoredSong } from './db';
import { BACKUP_FORMAT, BACKUP_VERSION, backupSchema, songSchema, type Backup } from './schemas';

export interface SongRepo {
  list(): Promise<StoredSong[]>;
  get(id: string): Promise<StoredSong | undefined>;
  put(song: StoredSong): Promise<void>;
  remove(id: string): Promise<void>;
}

export const songRepo: SongRepo = {
  async list() {
    const own = await db().songs.toArray();
    const byId = new Map<string, StoredSong>();
    for (const s of BUILTIN_SONGS) byId.set(s.id, s);
    for (const s of own) byId.set(s.id, s); // a stored copy of a built-in song wins (own melody, transpose)
    return [...byId.values()];
  },
  async get(id) {
    return (await db().songs.get(id)) ?? BUILTIN_SONGS.find((s) => s.id === id);
  },
  async put(song) {
    const parsed = songSchema.parse({ ...song, updatedAt: clock.now().toISOString() });
    await db().songs.put(parsed as StoredSong);
  },
  async remove(id) {
    await db().songs.delete(id);
    const takes = await db().takes.where('songId').equals(id).toArray();
    await db().audio.bulkDelete(takes.map((t) => t.audioRef));
    await db().takes.where('songId').equals(id).delete();
    await db().progress.where('songId').equals(id).delete();
  },
};

export interface TakeRepo {
  add(take: Take, audio: Blob): Promise<Take>;
  get(id: string): Promise<Take | undefined>;
  forUnit(songId: string, sectionId: string, unitKey: string): Promise<Take[]>;
  forSong(songId: string): Promise<Take[]>;
  recent(limit: number): Promise<Take[]>;
  all(): Promise<Take[]>;
  setPinned(id: string, pinned: boolean): Promise<void>;
  remove(id: string): Promise<void>;
  audio(ref: string): Promise<Blob | undefined>;
  cleanUp(keepDays: number): Promise<number>;
}

export const takeRepo: TakeRepo = {
  async add(take, audioBlob) {
    await db().transaction('rw', db().takes, db().audio, async () => {
      await db().audio.put({
        id: take.audioRef,
        blob: audioBlob,
        mime: take.audioMime,
        bytes: audioBlob.size,
      });
      const group = await db()
        .takes.where('[songId+sectionId+unitKey]')
        .equals([take.songId, take.sectionId, take.unitKey])
        .and(
          (t) =>
            t.day === take.day &&
            t.mode === take.mode &&
            (t.harmonyId ?? '') === (take.harmonyId ?? ''),
        )
        .toArray();
      const marked = markBestOfDay([...group, take]);
      await db().takes.bulkPut(marked);
      take.bestOfDay = marked.find((t) => t.id === take.id)?.bestOfDay ?? false;
    });
    return take;
  },
  get: (id) => db().takes.get(id),
  forUnit: (songId, sectionId, unitKey) =>
    db()
      .takes.where('[songId+sectionId+unitKey]')
      .equals([songId, sectionId, unitKey])
      .sortBy('at'),
  forSong: (songId) => db().takes.where('songId').equals(songId).sortBy('at'),
  async recent(limit) {
    return await db().takes.orderBy('at').reverse().limit(limit).toArray();
  },
  all: () => db().takes.toArray(),
  async setPinned(id, pinned) {
    await db().takes.update(id, { pinned });
  },
  async remove(id) {
    const t = await db().takes.get(id);
    if (!t) return;
    await db().audio.delete(t.audioRef);
    await db().takes.delete(id);
  },
  async audio(ref) {
    return (await db().audio.get(ref))?.blob;
  },
  async cleanUp(keepDays) {
    const all = await db().takes.toArray();
    const gone = takesToCleanUp(all, clock.now(), keepDays);
    if (!gone.length) return 0;
    await db().audio.bulkDelete(gone.map((t) => t.audioRef));
    await db().takes.bulkDelete(gone.map((t) => t.id));
    return gone.length;
  },
};

export interface ProgressRepo {
  get(key: string): Promise<Progress | undefined>;
  put(p: Progress): Promise<void>;
  forSong(songId: string): Promise<Progress[]>;
  all(): Promise<Progress[]>;
}

export const progressRepo: ProgressRepo = {
  get: (key) => db().progress.get(key),
  async put(p) {
    await db().progress.put(p);
  },
  forSong: (songId) => db().progress.where('songId').equals(songId).toArray(),
  all: () => db().progress.toArray(),
};

export interface SettingsRepo {
  getSettings(): Promise<Partial<Settings> | undefined>;
  putSettings(s: Settings): Promise<void>;
  getProfile(): Promise<VoiceProfile | undefined>;
  putProfile(p: VoiceProfile): Promise<void>;
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
}

export const settingsRepo: SettingsRepo = {
  async getSettings() {
    return (await db().kv.get('settings'))?.value as Partial<Settings> | undefined;
  },
  async putSettings(s) {
    await db().kv.put({ key: 'settings', value: s });
  },
  async getProfile() {
    return (await db().kv.get('profile'))?.value as VoiceProfile | undefined;
  },
  async putProfile(p) {
    await db().kv.put({ key: 'profile', value: p });
  },
  async get<T>(key: string) {
    return (await db().kv.get(key))?.value as T | undefined;
  },
  async put(key, value) {
    await db().kv.put({ key, value });
  },
};

// ---------------------------------------------------------------- backup

async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode(...buf.subarray(i, i + CH));
  return btoa(s);
}

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new Blob([buf], { type: mime });
}

export async function exportAll(): Promise<Blob> {
  const d = db();
  const [songs, takes, progress, kv, audio] = await Promise.all([
    d.songs.toArray(),
    d.takes.toArray(),
    d.progress.toArray(),
    d.kv.toArray(),
    d.audio.toArray(),
  ]);
  const backup: Backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: clock.now().toISOString(),
    songs: songs as Backup['songs'],
    takes: takes as Backup['takes'],
    progress: progress as Backup['progress'],
    kv,
    audio: await Promise.all(
      audio.map(async (a) => ({ id: a.id, mime: a.mime, base64: await blobToBase64(a.blob) })),
    ),
  };
  return new Blob([JSON.stringify(backup)], { type: 'application/json' });
}

/** Migrate older backup files to the current shape (only v1 exists so far). */
export function migrateBackup(raw: unknown): Backup {
  const data = raw as { format?: string; version?: number };
  if (data?.format !== BACKUP_FORMAT) throw new Error('Dit is geen back-up van De Munnik.');
  if ((data.version ?? 0) > BACKUP_VERSION)
    throw new Error('Deze back-up komt uit een nieuwere versie van de app.');
  return backupSchema.parse(raw);
}

export async function importAll(
  file: Blob,
  mode: 'samenvoegen' | 'vervangen',
): Promise<{ songs: number; takes: number }> {
  const text = await file.text();
  const backup = migrateBackup(JSON.parse(text));
  const d = db();
  await d.transaction('rw', [d.songs, d.takes, d.progress, d.kv, d.audio], async () => {
    if (mode === 'vervangen')
      await Promise.all([
        d.songs.clear(),
        d.takes.clear(),
        d.progress.clear(),
        d.kv.clear(),
        d.audio.clear(),
      ]);
    await d.songs.bulkPut(backup.songs as StoredSong[]);
    await d.takes.bulkPut(backup.takes as Take[]);
    await d.progress.bulkPut(backup.progress as Progress[]);
    await d.kv.bulkPut(backup.kv);
    await d.audio.bulkPut(
      backup.audio.map((a) => {
        const blob = base64ToBlob(a.base64, a.mime);
        return { id: a.id, mime: a.mime, blob, bytes: blob.size };
      }),
    );
  });
  return { songs: backup.songs.length, takes: backup.takes.length };
}

export async function wipeAll(): Promise<void> {
  const d = db();
  await Promise.all([
    d.songs.clear(),
    d.takes.clear(),
    d.progress.clear(),
    d.kv.clear(),
    d.audio.clear(),
  ]);
}

export async function storageUse(): Promise<{
  usage: number;
  quota: number;
  persisted: boolean;
  audioBytes: number;
}> {
  let usage = 0;
  let quota = 0;
  let persisted = false;
  try {
    const est = await navigator.storage?.estimate?.();
    usage = est?.usage ?? 0;
    quota = est?.quota ?? 0;
    persisted = (await navigator.storage?.persisted?.()) ?? false;
  } catch {
    /* not available */
  }
  let audioBytes = 0;
  await db().audio.each((a) => (audioBytes += a.bytes));
  return { usage, quota, persisted, audioBytes };
}

export async function requestPersistence(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export function isOwnSong(s: Song): boolean {
  return s.origin === 'eigen';
}
