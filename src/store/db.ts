/**
 * IndexedDB (Dexie) with schema versions and migrations. Data and recordings
 * stay on the device.
 *
 * v1: songs, takes, audio, progress, kv
 * v2: takes indexed by harmonyId and unitKey; upgrade fills unitKey/day on old takes
 */
import Dexie, { type Table } from 'dexie';
import type { Progress, Song, Take } from '../domain/types';

export interface AudioRow {
  id: string;
  blob: Blob;
  mime: string;
  bytes: number;
}

export interface KvRow {
  key: string;
  value: unknown;
}

export type StoredSong = Song & { updatedAt?: string };

export const DB_NAME = 'demunnik';
export const DB_VERSION = 2;

export class MunnikDB extends Dexie {
  songs!: Table<StoredSong, string>;
  takes!: Table<Take, string>;
  audio!: Table<AudioRow, string>;
  progress!: Table<Progress, string>;
  kv!: Table<KvRow, string>;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores({
      songs: 'id, origin, title',
      takes: 'id, songId, [songId+sectionId], day, at, bestOfDay, pinned',
      audio: 'id',
      progress: 'key, songId, lastAt',
      kv: 'key',
    });
    this.version(2)
      .stores({
        takes:
          'id, songId, [songId+sectionId], [songId+sectionId+unitKey], harmonyId, day, at, bestOfDay, pinned',
      })
      .upgrade((tx) => migrateTakesV1toV2(tx.table('takes')));
  }
}

/** Exported for tests: fill fields that v1 takes could miss. */
export async function migrateTakesV1toV2(table: Table): Promise<void> {
  await table.toCollection().modify((t: Partial<Take> & { at: string }) => {
    if (!t.unitKey) t.unitKey = t.phraseIndex !== undefined ? `p${t.phraseIndex}` : 'sectie';
    if (!t.day) {
      const d = new Date(t.at);
      t.day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (t.pinned === undefined) t.pinned = false;
    if (t.bestOfDay === undefined) t.bestOfDay = false;
  });
}

let instance: MunnikDB | null = null;

export function db(): MunnikDB {
  if (!instance) instance = new MunnikDB();
  return instance;
}

/** Tests: use a fresh database. */
export function setDb(next: MunnikDB | null): void {
  instance = next;
}
