import type { User } from '@supabase/supabase-js';
import settingsJson from '../config/settings.json';
import type { GameSettings, QualityLevel } from '../config/types';
import { AuthError, isNetworkError } from './errors';
import {
  isRecord,
  mergeBestLaps,
  normalizeBestLaps,
  normalizeStringArray,
  unionStrings,
} from './profileUtils';
import { getSupabase } from './supabaseClient';
import type { GuestProfile, Profile, ProfilePatch, SaveResult } from './types';

const DEFAULT_SETTINGS = settingsJson as GameSettings;
const CACHE_PREFIX = 'tazblur.profile.';
const OUTBOX_KEY = 'tazblur.outbox.v1';

export function isQuality(value: unknown): value is QualityLevel {
  return value === 'low' || value === 'medium' || value === 'high';
}

// Turn the JSONB snapshot into a complete, typed GameSettings object. The
// current UI only exposes graphics quality, but the full snapshot is stored.
export function resolveSettings(stored: unknown): GameSettings {
  const base = structuredClone(DEFAULT_SETTINGS);

  if (isRecord(stored) && isRecord(stored.graphics) && isQuality(stored.graphics.quality)) {
    base.graphics.quality = stored.graphics.quality;
  }

  return base;
}

export async function loadProfile(user: User): Promise<Profile> {
  const fallback = { id: user.id, username: deriveUsername(user) };

  try {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) throw error;

    if (data) {
      const profile = normalizeProfile(data, fallback);
      writeCache(profile);
      return profile;
    }

    const created = await createProfile(user, fallback);
    writeCache(created);
    return created;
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

  // Combine any offline changes with this new patch before sending, so the
  // server never receives an older snapshot.
  const queued = takeQueuedPatch(userId);
  const combined = queued ? mergePatch(queued, patch) : patch;
  const merged = applyPatch(cached, combined);
  writeCache(merged);

  try {
    const { data, error } = await getSupabase()
      .from('profiles')
      .update(combined)
      .eq('id', userId)
      .select('*')
      .maybeSingle();

    if (error) throw error;

    const profile = data
      ? normalizeProfile(data, { id: userId, username: merged.username })
      : merged;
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

// Retry queued writes. Called after login and when the browser goes online.
export async function flushPendingSaves(userId: string): Promise<boolean> {
  const outbox = readOutbox();
  const patch = outbox[userId];
  if (!patch) return true;

  try {
    const { error } = await getSupabase().from('profiles').update(patch).eq('id', userId);
    if (error) throw error;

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

  // A new account has no quality yet, so keep the guest's choice. Once the
  // account has its own settings, the account wins.
  const settings = readQuality(profile.settings)
    ? profile.settings
    : resolveSettings(guest.settings);

  return { best_laps, unlocked_cars, settings };
}

async function createProfile(
  user: User,
  fallback: { id: string; username: string },
): Promise<Profile> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const username = attempt === 0 ? fallback.username : withSuffix(fallback.username, attempt);

    const { data, error } = await getSupabase()
      .from('profiles')
      .insert({ id: user.id, username })
      .select('*')
      .single();

    if (!error && data) {
      return normalizeProfile(data, { id: user.id, username });
    }

    lastError = error;
    if (!isUniqueViolation(error)) break;
  }

  if (isNetworkError(lastError)) return emptyProfile(fallback);
  throw new AuthError('unknown', 'Could not create your profile. Please try again.');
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

function deriveUsername(user: User): string {
  const metadata = user.user_metadata as Record<string, unknown> | null | undefined;
  const candidate =
    metadata && typeof metadata.username === 'string' ? metadata.username : '';

  if (isValidUsername(candidate)) return candidate;

  const emailPrefix = (user.email ?? 'player').split('@')[0] ?? 'player';
  const sanitized = sanitizeUsername(emailPrefix);
  return sanitized.length >= 3 ? sanitized : `player_${user.id.slice(0, 6)}`;
}

function sanitizeUsername(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 16);
  return cleaned.length >= 3 ? cleaned : 'player';
}

function withSuffix(base: string, attempt: number): string {
  const suffix = attempt.toString(36);
  const room = Math.max(3, 16 - suffix.length - 1);
  return `${base.slice(0, room)}_${suffix}`;
}

function isValidUsername(value: string): boolean {
  return /^[A-Za-z0-9_]{3,16}$/.test(value);
}

function isUniqueViolation(error: unknown): boolean {
  if (!isRecord(error)) return false;
  if (error.code === '23505') return true;
  return (
    typeof error.message === 'string' &&
    error.message.toLowerCase().includes('duplicate key')
  );
}
