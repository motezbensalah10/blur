import {
  isRecord,
  mergeBestLaps,
  normalizeBestLaps,
  normalizeStringArray,
  unionStrings,
} from './profileUtils';
import type { GuestProfile, ProfilePatch } from './types';

const GUEST_KEY = 'tazblur.guest.v1';
const GUEST_ACTIVE_KEY = 'tazblur.guest.active.v1';

function createEmptyGuest(): GuestProfile {
  return {
    id: 'guest',
    username: 'GUEST',
    best_laps: {},
    unlocked_cars: [],
    settings: {},
    created_at: new Date().toISOString(),
  };
}

function normalizeGuest(value: unknown): GuestProfile | null {
  if (!isRecord(value)) return null;

  return {
    id: 'guest',
    username:
      typeof value.username === 'string' && value.username.length > 0
        ? value.username
        : 'GUEST',
    best_laps: normalizeBestLaps(value.best_laps),
    unlocked_cars: normalizeStringArray(value.unlocked_cars),
    settings: isRecord(value.settings) ? value.settings : {},
    created_at:
      typeof value.created_at === 'string'
        ? value.created_at
        : new Date().toISOString(),
  };
}

export function loadGuestProfile(): GuestProfile | null {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    if (!raw) return null;
    return normalizeGuest(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function ensureGuestProfile(): GuestProfile {
  const existing = loadGuestProfile();
  if (existing) {
    setGuestActive(true);
    return existing;
  }

  const created = createEmptyGuest();
  writeGuest(created);
  setGuestActive(true);
  return created;
}

export function saveGuestProfile(patch: ProfilePatch): GuestProfile {
  const current = loadGuestProfile() ?? createEmptyGuest();

  const next: GuestProfile = {
    ...current,
    username: patch.username ?? current.username,
    best_laps: patch.best_laps
      ? mergeBestLaps(current.best_laps, patch.best_laps)
      : current.best_laps,
    unlocked_cars: patch.unlocked_cars
      ? unionStrings(current.unlocked_cars, patch.unlocked_cars)
      : current.unlocked_cars,
    settings: patch.settings ?? current.settings,
  };

  writeGuest(next);
  return next;
}

export function hasGuestProgress(): boolean {
  const guest = loadGuestProfile();
  if (!guest) return false;

  return (
    Object.keys(guest.best_laps).length > 0 ||
    guest.unlocked_cars.length > 0 ||
    (isRecord(guest.settings) && Object.keys(guest.settings).length > 0)
  );
}

export function clearGuestProfile(): void {
  try {
    localStorage.removeItem(GUEST_KEY);
  } catch {
    // Ignore storage failures.
  }
  setGuestActive(false);
}

export function setGuestActive(active: boolean): void {
  try {
    if (active) localStorage.setItem(GUEST_ACTIVE_KEY, '1');
    else localStorage.removeItem(GUEST_ACTIVE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function isGuestActive(): boolean {
  try {
    return localStorage.getItem(GUEST_ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeGuest(guest: GuestProfile): void {
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(guest));
  } catch {
    // Ignore storage failures.
  }
}
