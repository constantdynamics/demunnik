import type { Song } from '../../domain/types';
import { amazingGrace } from './amazing-grace';
import { auldLangSyne } from './auld-lang-syne';
import { guantanamera } from './guantanamera';

export const BUILTIN_SONGS: Song[] = [amazingGrace, auldLangSyne, guantanamera];

export function builtinSong(id: string): Song | undefined {
  return BUILTIN_SONGS.find((s) => s.id === id);
}
