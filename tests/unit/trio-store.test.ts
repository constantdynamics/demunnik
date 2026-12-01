/**
 * Trio data model (D34/D35): stored takes keep everything needed to recompute a
 * trio verdict, old takes still parse, and old settings get the new volume.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings } from '../../src/store/app';
import { migrateBackup } from '../../src/store/repos';
import { BACKUP_FORMAT, BACKUP_VERSION, takeSchema } from '../../src/store/schemas';
import type { Settings, Take } from '../../src/domain/types';
import { input } from './scoring-fixtures';

function duetTake(): Take {
  return {
    id: 't1',
    songId: 'amazing-grace',
    sectionId: 'c1',
    phraseIndex: 0,
    harmonyId: 'engine:terts-onder',
    level: 2,
    mode: 'oefen',
    support: 0,
    at: '2026-11-28T10:00:00.000Z',
    verdict: 'raak',
    score: {
      total: 92,
      pitch: 94,
      timing: 90,
      stability: 88,
      inTuneRatio: 0.9,
      meanCents: -3,
      melodyCaptureRatio: 0,
      octaveShift: 0,
    },
    tipId: 'raak',
    tipText: 'Raak.',
    pitchTrack: [
      { t: 0, hz: null, clarity: 0 },
      { t: 10, hz: 329.6, clarity: 0.95 },
    ],
    audioRef: 'a1',
    bestOfDay: true,
    pinned: false,
    unitKey: 'p0',
    day: '2026-11-28',
    scoring: JSON.parse(JSON.stringify(input)),
    tempo: 1,
    transpose: 0,
    durationMs: 5600,
    audioMime: 'audio/wav',
    latencyMs: 60,
    attempt: 1,
  };
}

function trioTake(): Take {
  const t = duetTake();
  return {
    ...t,
    harmonyId: 'trio:folk:laag',
    level: 4,
    score: { ...t.score, voiceCaptureRatio: 0.125 },
    scoring: {
      ...t.scoring,
      others: [
        {
          part: 'hoog',
          name: 'bovenstem',
          notes: [
            { pitch: 71, startMs: 0, endMs: 700, why: 'terts boven' },
            { pitch: 72, startMs: 700, endMs: 1400, lyric: 'ma' },
          ],
        },
      ],
    },
    trio: { voicing: 'folk', part: 'laag', melodyShift: -12, thirdOn: false },
  };
}

describe('trio takes in storage', () => {
  it('a Zod round trip keeps trio, scoring.others and voiceCaptureRatio', () => {
    const take = trioTake();
    const parsed: Take = takeSchema.parse(JSON.parse(JSON.stringify(take)));
    expect(parsed).toEqual(take);
    expect(parsed.trio).toEqual({
      voicing: 'folk',
      part: 'laag',
      melodyShift: -12,
      thirdOn: false,
    });
    expect(parsed.scoring.others?.[0].notes).toHaveLength(2);
    expect(parsed.score.voiceCaptureRatio).toBe(0.125);
  });

  it('an old duet take parses unchanged, without trio fields', () => {
    const take = duetTake();
    const parsed = takeSchema.parse(JSON.parse(JSON.stringify(take)));
    expect(parsed).toEqual(take);
    expect('trio' in parsed).toBe(false);
    expect('others' in parsed.scoring).toBe(false);
    expect('voiceCaptureRatio' in parsed.score).toBe(false);
  });

  it('rejects an unknown voicing or part', () => {
    const bad = JSON.parse(JSON.stringify(trioTake()));
    bad.trio.voicing = 'barbershop';
    expect(takeSchema.safeParse(bad).success).toBe(false);
    const bad2 = JSON.parse(JSON.stringify(trioTake()));
    bad2.scoring.others[0].part = 'alt';
    expect(takeSchema.safeParse(bad2).success).toBe(false);
  });

  it('a backup with a trio take keeps it (backup version unchanged)', () => {
    expect(BACKUP_VERSION).toBe(1);
    const take = trioTake();
    const backup = migrateBackup(
      JSON.parse(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: 1,
          exportedAt: '2026-11-28T10:00:00.000Z',
          songs: [],
          takes: [take, duetTake()],
          progress: [],
          kv: [],
          audio: [],
        }),
      ),
    );
    expect(backup.takes[0]).toEqual(take);
    expect(backup.takes[1]).toEqual(duetTake());
  });
});

describe('settings: volume of the third voice', () => {
  it('defaults to 0.7', () => {
    expect(DEFAULT_SETTINGS.volumes.third).toBe(0.7);
    expect(mergeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('old stored settings without it get the default and keep their own volumes', () => {
    const old = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Partial<Settings>;
    const vols = old.volumes as Partial<Settings['volumes']>;
    delete vols.third;
    vols.melody = 0.4;
    old.tolerance = 'mild';
    const merged = mergeSettings(old);
    expect(merged.volumes.third).toBe(0.7);
    expect(merged.volumes.melody).toBe(0.4);
    expect(merged.tolerance).toBe('mild');
  });

  it('a stored value wins', () => {
    const s = mergeSettings({
      volumes: { ...DEFAULT_SETTINGS.volumes, third: 0.3 },
    });
    expect(s.volumes.third).toBe(0.3);
  });
});

describe('settings: the volume panel (D36)', () => {
  it('a support or master volume below 10 % (the 1.2 slider went to 0) comes back at 10 %', () => {
    const s = mergeSettings({
      volumes: { ...DEFAULT_SETTINGS.volumes, support: 0, master: 0.05, melody: 0 },
    });
    expect(s.volumes.support).toBe(0.1);
    expect(s.volumes.master).toBe(0.1);
    expect(s.volumes.melody).toBe(0); // a voice switched off stays off
  });

  it('the panel fields are optional and kept', () => {
    expect(mergeSettings(undefined).mixerOpen).toBeUndefined();
    const s = mergeSettings({ mixerOpen: true, volumesOff: { melody: 0.6 } });
    expect(s.mixerOpen).toBe(true);
    expect(s.volumesOff).toEqual({ melody: 0.6 });
  });
});
