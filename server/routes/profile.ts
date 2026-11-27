import { Router } from 'express';
import { isValidUsername } from '../auth.js';
import { ensureProfile, profiles, users, type ProfileDoc } from '../db.js';
import type { AuthRequest } from '../auth.js';

const router = Router();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeBestLaps(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};

  const result: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value).slice(0, 200)) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      result[key.slice(0, 120)] = raw;
    }
  }
  return result;
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .slice(0, 200)
    .map((item) => item.slice(0, 120));
}

function mergeBestLaps(
  a: Record<string, number>,
  b: Record<string, number>,
): Record<string, number> {
  const result = { ...a };
  for (const [key, seconds] of Object.entries(b)) {
    const existing = result[key];
    result[key] = existing === undefined ? seconds : Math.min(existing, seconds);
  }
  return result;
}

function unionStrings(a: string[], b: string[]): string[] {
  return Array.from(new Set([...a, ...b]));
}

function serializeProfile(doc: ProfileDoc): Record<string, unknown> {
  return {
    id: doc._id.toHexString(),
    username: doc.username,
    best_laps: doc.best_laps,
    unlocked_cars: doc.unlocked_cars,
    settings: doc.settings,
    created_at: doc.createdAt.toISOString(),
  };
}

router.get('/', async (req: AuthRequest, res) => {
  const profile = await ensureProfile(req.user!._id, req.user!.username);
  res.json({ profile: serializeProfile(profile) });
});

router.patch('/', async (req: AuthRequest, res) => {
  const user = req.user!;
  const profile = await ensureProfile(user._id, user.username);
  const patch = isRecord(req.body) ? req.body : {};
  const update: Partial<ProfileDoc> = {};

  if (typeof patch.username === 'string') {
    const username = patch.username.trim();
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: { code: 'invalid_username', message: 'Username must be 3-16 letters, numbers or _.' },
      });
      return;
    }

    if (username !== user.username) {
      const taken = await users().findOne(
        { username, _id: { $ne: user._id } },
        { projection: { _id: 1 } },
      );
      if (taken) {
        res.status(409).json({
          error: { code: 'username_taken', message: 'That username is already taken.' },
        });
        return;
      }

      update.username = username;
      await users().updateOne({ _id: user._id }, { $set: { username } });
    }
  }

  if (isRecord(patch.best_laps)) {
    update.best_laps = mergeBestLaps(profile.best_laps, normalizeBestLaps(patch.best_laps));
  }
  if (Array.isArray(patch.unlocked_cars)) {
    update.unlocked_cars = unionStrings(
      profile.unlocked_cars,
      normalizeStringArray(patch.unlocked_cars),
    );
  }
  if (isRecord(patch.settings)) {
    update.settings = patch.settings;
  }

  if (Object.keys(update).length === 0) {
    res.json({ profile: serializeProfile(profile) });
    return;
  }

  const updated = await profiles().findOneAndUpdate(
    { _id: user._id },
    { $set: update },
    { returnDocument: 'after' },
  );

  res.json({ profile: serializeProfile(updated ?? { ...profile, ...update }) });
});

export default router;
