import settingsJson from '../config/settings.json';
import type { GameSettings, QualityLevel } from '../config/types';
import { apiRequest } from './apiClient';
import { AuthError, isNetworkError } from './errors';
import {
  isRecord,
  mergeBestLaps,
  normalizeBestLaps,
  normalizeStringArray,
  unionStrings,
} from './profileUtils';
import type { AuthUser, GuestProfile, Profile, ProfilePatch, SaveResult } from './types';

const DEFAULT_SETTINGS = settingsJson as GameSettings;
const CACHE_PREFIX = 'tazblur.profile.';
const OUTBOX_KEY = 'tazblur.outbox.v1';

export function isQuality(value: unknown): value is QualityLevel {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function resolveSettings(stored: unknown): GameSettings {
  const base = structuredClone(DEFAULT_SETTINGS);

  if (isRecord(stored) && isRecord(stored.graphics) && isQuality(stored.graphics.quality)) {
    base.graphics.quality = stored.graphics.quality;
  }

  return base;
}

export async function loadProfile(user: AuthUser): Promise<Profile> {
  const fallback = { id: user.id, username: user.username };

  try {
    const data = await apiRequest<{ profile: unknown }>('/profile');
    const profile = normalizeProfile(data.profile, fallback);
    writeCache(profile);
    return profile;
  } catch (error) {
    const cached = readCache(user.id);
    if (cached) return cached;

    if (isNetworkError(error)) {
      const offline = emptyProfile(fallback);
      writeCache(offline);
      return offline;
    }

    throw new AuthError('unknown', 'Could not load your profile. Please try again.');
  }
}

export async function saveProfile(
  userId: string,
  patch: ProfilePatch,
): Promise<SaveResult> {
  const cached =
    readCache(userId) ?? emptyProfile({ id: userId, username: 'PLAYER' });

  const queued = takeQueuedPatch(userId);
  const combined = queued ? mergePatch(queued, patch) : patch;
  const merged = applyPatch(cached, combined);
  writeCache(merged);

  try {
    const data = await apiRequest<{ profile: unknown }>('/profile', {
      method: 'PATCH',
      body: JSON.stringify(combined),
    });

    const profile = normalizeProfile(data.profile, { id: userId, username: merged.username });
    writeCache(profile);
    return { profile, synced: true };
  } catch (error) {
    if (isNetworkError(error)) {
      enqueuePatch(userId, combined);
      return { profile: merged, synced: false };
    }
    throw new AuthError('unknown', 'Could not save your progress. Please try again.');
  }
}

export async function flushPendingSaves(userId: string): Promise<boolean> {
  const outbox = readOutbox();
  const patch = outbox[userId];
  if (!patch) return true;

  try {
    await apiRequest('/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });

    delete outbox[userId];
    writeOutbox(outbox);
    return true;
  } catch {
    return false;
  }
}

export function mergeGuestIntoProfile(
  profile: Profile,
  guest: GuestProfile,
): ProfilePatch {
  const best_laps = mergeBestLaps(profile.best_laps, guest.best_laps);
  const unlocked_cars = unionStrings(profile.unlocked_cars, guest.unlocked_cars);

  const settings = readQuality(profile.settings)
    ? profile.settings
    : resolveSettings(guest.settings);

  return { best_laps, unlocked_cars, settings };
}

function normalizeProfile(
  row: unknown,
  fallback: { id: string; username: string },
): Profile {
  const record = isRecord(row) ? row : {};

  return {
    id: typeof record.id === 'string' ? record.id : fallback.id,
    username:
      typeof record.username === 'string' && record.username.length > 0
        ? record.username
        : fallback.username,
    best_laps: normalizeBestLaps(record.best_laps),
    unlocked_cars: normalizeStringArray(record.unlocked_cars),
    settings: isRecord(record.settings) ? record.settings : {},
    created_at:
      typeof record.created_at === 'string'
        ? record.created_at
        : new Date().toISOString(),
  };
}

function emptyProfile(fallback: { id: string; username: string }): Profile {
  return {
    id: fallback.id,
    username: fallback.username,
    best_laps: {},
    unlocked_cars: [],
    settings: {},
    created_at: new Date().toISOString(),
  };
}

function applyPatch(profile: Profile, patch: ProfilePatch): Profile {
  return {
    ...profile,
    username: patch.username ?? profile.username,
    best_laps: patch.best_laps
      ? mergeBestLaps(profile.best_laps, patch.best_laps)
      : profile.best_laps,
    unlocked_cars: patch.unlocked_cars
      ? unionStrings(profile.unlocked_cars, patch.unlocked_cars)
      : profile.unlocked_cars,
    settings: patch.settings ?? profile.settings,
  };
}

function mergePatch(base: ProfilePatch, next: ProfilePatch): ProfilePatch {
  const merged: ProfilePatch = { ...base, ...next };

  if (base.best_laps || next.best_laps) {
    merged.best_laps = mergeBestLaps(base.best_laps ?? {}, next.best_laps ?? {});
  }
  if (base.unlocked_cars || next.unlocked_cars) {
    merged.unlocked_cars = unionStrings(
      base.unlocked_cars ?? [],
      next.unlocked_cars ?? [],
    );
  }

  return merged;
}

function enqueuePatch(userId: string, patch: ProfilePatch): void {
  const outbox = readOutbox();
  outbox[userId] = mergePatch(outbox[userId] ?? {}, patch);
  writeOutbox(outbox);
}

function takeQueuedPatch(userId: string): ProfilePatch | null {
  const outbox = readOutbox();
  const patch = outbox[userId];
  if (!patch) return null;

  delete outbox[userId];
  writeOutbox(outbox);
  return patch;
}

function readOutbox(): Record<string, ProfilePatch> {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    if (!raw) return {};

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};

    const result: Record<string, ProfilePatch> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (isRecord(value)) result[key] = value as ProfilePatch;
    }
    return result;
  } catch {
    return {};
  }
}

function writeOutbox(outbox: Record<string, ProfilePatch>): void {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  } catch {
    // Ignore storage failures; the next save will try again.
  }
}

function readCache(userId: string): Profile | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + userId);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;

    return normalizeProfile(parsed, { id: userId, username: 'PLAYER' });
  } catch {
    return null;
  }
}

function writeCache(profile: Profile): void {
  try {
    localStorage.setItem(CACHE_PREFIX + profile.id, JSON.stringify(profile));
  } catch {
    // Ignore storage failures.
  }
}

function readQuality(settings: unknown): QualityLevel | null {
  if (
    isRecord(settings) &&
    isRecord(settings.graphics) &&
    isQuality(settings.graphics.quality)
  ) {
    return settings.graphics.quality;
  }
  return null;
}
