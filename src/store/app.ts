/**
 * App-wide UI state (Zustand): settings, voice profile and songs, loaded from
 * IndexedDB before the app renders.
 */
import { create } from 'zustand';
import type { Settings, VoiceProfile } from '../domain/types';
import type { StoredSong } from './db';
import { requestPersistence, settingsRepo, songRepo, takeRepo } from './repos';

export const DEFAULT_SETTINGS: Settings = {
  tolerance: 'normaal',
  a4: 440,
  noteNames: 'letters',
  phraseLength: 'regel',
  supportSteps: [1, 0.6, 0.3, 0],
  masteryStreak: 3,
  countIn: true,
  startNote: true,
  spokenTips: false,
  keepTakesDays: 7,
  theme: 'systeem',
  outputType: 'bedraad',
  demoCount: 1,
  autoContinue: true,
  accompaniment: 'uit',
  volumes: {
    melody: 0.8,
    support: 0.8,
    accomp: 0.5,
    click: 0.5,
    cue: 0.6,
    master: 0.85,
    third: 0.7,
  },
  showLyrics: true,
  pauseHintMinutes: 20,
  experimentalAudio: false,
  onboarded: false,
};

export const VOICE_TYPES: { id: string; label: string; lowest: number; highest: number }[] = [
  { id: 'bas', label: 'Bas', lowest: 40, highest: 60 },
  { id: 'bariton', label: 'Bariton', lowest: 43, highest: 64 },
  { id: 'tenor', label: 'Tenor', lowest: 48, highest: 69 },
  { id: 'alt', label: 'Alt', lowest: 53, highest: 74 },
  { id: 'mezzo', label: 'Mezzosopraan', lowest: 57, highest: 77 },
  { id: 'sopraan', label: 'Sopraan', lowest: 60, highest: 81 },
];

export const DEFAULT_PROFILE: VoiceProfile = {
  lowest: 45,
  highest: 66,
  latencyMs: { bedraad: 60, bluetooth: 220, speaker: 60 },
  latencyMeasured: {},
  voiceType: undefined,
};

interface AppState {
  ready: boolean;
  settings: Settings;
  profile: VoiceProfile;
  songs: StoredSong[];
  load(): Promise<void>;
  updateSettings(p: Partial<Settings>): void;
  updateProfile(p: Partial<VoiceProfile>): void;
  refreshSongs(): Promise<void>;
  saveSong(s: StoredSong): Promise<void>;
  deleteSong(id: string): Promise<void>;
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  settings: DEFAULT_SETTINGS,
  profile: DEFAULT_PROFILE,
  songs: [],
  async load() {
    const [s, p, songs] = await Promise.all([
      settingsRepo.getSettings(),
      settingsRepo.getProfile(),
      songRepo.list(),
    ]);
    const settings = mergeSettings(s);
    set({
      ready: true,
      settings,
      profile: {
        ...DEFAULT_PROFILE,
        ...(p ?? {}),
        latencyMs: { ...DEFAULT_PROFILE.latencyMs, ...(p?.latencyMs ?? {}) },
      },
      songs,
    });
    // Housekeeping after load: old takes, persistent storage.
    void takeRepo.cleanUp(settings.keepTakesDays);
    if (settings.onboarded) void requestPersistence();
  },
  updateSettings(p) {
    const settings = { ...get().settings, ...p };
    set({ settings });
    void settingsRepo.putSettings(settings);
  },
  updateProfile(p) {
    const profile = { ...get().profile, ...p };
    set({ profile });
    void settingsRepo.putProfile(profile);
  },
  async refreshSongs() {
    set({ songs: await songRepo.list() });
  },
  async saveSong(s) {
    await songRepo.put(s);
    await get().refreshSongs();
  },
  async deleteSong(id) {
    await songRepo.remove(id);
    await get().refreshSongs();
  },
}));

/**
 * The lowest volume of "Jouw stem" and "Totaal" in the volume panel (D36): your own
 * line goes silent with its switch, and the whole app never goes silent at all.
 */
export const MIN_AUDIBLE_VOLUME = 0.1;

/**
 * Stored settings over the defaults. Settings saved before a field existed (such
 * as `volumes.third`, D35) get its default; no migration is needed. A support or
 * master volume below MIN_AUDIBLE_VOLUME (the 1.2 slider went to 0) is raised to it.
 */
export function mergeSettings(stored: Partial<Settings> | undefined): Settings {
  const volumes = { ...DEFAULT_SETTINGS.volumes, ...(stored?.volumes ?? {}) };
  return {
    ...DEFAULT_SETTINGS,
    ...(stored ?? {}),
    volumes: {
      ...volumes,
      support: Math.max(MIN_AUDIBLE_VOLUME, volumes.support),
      master: Math.max(MIN_AUDIBLE_VOLUME, volumes.master),
    },
  };
}

export function latencyFor(profile: VoiceProfile, settings: Settings): number {
  return profile.latencyMs[settings.outputType] ?? 60;
}
