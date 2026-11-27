import { Router } from 'express';
import { MongoServerError, ObjectId } from 'mongodb';
import {
  apiUrl,
  clientUrl,
  hashPassword,
  hashToken,
  isValidEmail,
  isValidPassword,
  isValidUsername,
  mailConfigured,
  normalizeEmail,
  publicUser,
  randomToken,
  requireAuth,
  sendMail,
  signSession,
  verifyPassword,
  type AuthRequest,
} from '../auth.js';
import { ensureProfile, users, type UserDoc } from '../db.js';

const router = Router();

function fail(
  res: import('express').Response,
  status: number,
  code: string,
  message: string,
): void {
  res.status(status).json({ error: { code, message } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function duplicateField(error: unknown): 'email' | 'username' | null {
  if (!(error instanceof MongoServerError) || error.code !== 11000) return null;
  const pattern = error.keyPattern ?? {};
  if ('email' in pattern) return 'email';
  if ('username' in pattern) return 'username';
  return null;
}

router.post('/register', async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidUsername(username)) {
    fail(res, 400, 'invalid_username', 'Username must be 3-16 letters, numbers or _.');
    return;
  }
  if (!isValidEmail(email)) {
    fail(res, 400, 'invalid_email', 'Enter a valid email address.');
    return;
  }
  if (!isValidPassword(password)) {
    fail(res, 400, 'weak_password', 'Password must be at least 8 characters with a letter and a number.');
    return;
  }

  const collection = users();

  if (await collection.findOne({ username })) {
    fail(res, 409, 'username_taken', 'That username is already taken.');
    return;
  }
  if (await collection.findOne({ email })) {
    fail(res, 409, 'email_taken', 'An account with this email already exists. Sign in instead.');
    return;
  }

  const needsConfirmation = mailConfigured();
  const confirmationToken = needsConfirmation ? randomToken() : null;
  const user: UserDoc = {
    _id: new ObjectId(),
    email,
    username,
    passwordHash: await hashPassword(password),
    emailConfirmed: !needsConfirmation,
    ...(confirmationToken
      ? {
          confirmationTokenHash: hashToken(confirmationToken),
          confirmationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        }
      : {}),
    createdAt: new Date(),
  };

  try {
    await collection.insertOne(user);
    await ensureProfile(user._id, user.username);
  } catch (error) {
    const field = duplicateField(error);
    if (field) {
      await collection.deleteOne({ _id: user._id }).catch(() => undefined);
      fail(
        res,
        409,
        field === 'username' ? 'username_taken' : 'email_taken',
        field === 'username'
          ? 'That username is already taken.'
          : 'An account with this email already exists. Sign in instead.',
      );
      return;
    }
    throw error;
  }

  if (confirmationToken) {
    await sendMail(
      email,
      'Confirm your TazBlur account',
      `Confirm your email: ${apiUrl('/auth/confirm', { token: confirmationToken })}\n\nThis link expires in 24 hours.`,
    ).catch((error) => console.warn('[TazBlur] Could not send confirmation email:', error));
  }

  res.json({
    user: publicUser(user),
    ...(needsConfirmation ? {} : { token: signSession(user._id.toHexString()) }),
    needsEmailConfirmation: needsConfirmation,
  });
});

router.post('/login', async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    fail(res, 400, 'invalid_credentials', 'Wrong email or password.');
    return;
  }

  const user = await users().findOne({ email });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    fail(res, 401, 'invalid_credentials', 'Wrong email or password.');
    return;
  }
  if (!user.emailConfirmed) {
    fail(res, 403, 'email_not_confirmed', 'Please confirm your email before signing in.');
    return;
  }

  res.json({
    user: publicUser(user),
    token: signSession(user._id.toHexString()),
  });
});

router.post('/logout', (_req, res) => {
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: publicUser(req.user as UserDoc) });
});

router.get('/username-available', async (req, res) => {
  const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';
  if (!isValidUsername(username)) {
    res.json({ available: false });
    return;
  }

  const existing = await users().findOne({ username }, { projection: { _id: 1 } });
  res.json({ available: existing === null });
});

router.get('/confirm', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const user = token
    ? await users().findOne({ confirmationTokenHash: hashToken(token) })
    : null;

  if (!user || !user.confirmationExpiresAt || user.confirmationExpiresAt < new Date()) {
    res.redirect(302, clientUrl('/', { error: 'This confirmation link is invalid or has expired.' }));
    return;
  }

  await users().updateOne(
    { _id: user._id },
    {
      $set: { emailConfirmed: true },
      $unset: { confirmationTokenHash: '', confirmationExpiresAt: '' },
    },
  );

  res.redirect(302, clientUrl('/', { confirmed: '1' }));
});

router.post('/forgot', async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
  const user = email ? await users().findOne({ email }) : null;

  if (user) {
    const token = randomToken();
    await users().updateOne(
      { _id: user._id },
      {
        $set: {
          resetTokenHash: hashToken(token),
          resetExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      },
    );

    const link = clientUrl('/', { type: 'recovery', token });
    await sendMail(
      email,
      'Reset your TazBlur password',
      `Reset your password: ${link}\n\nThis link expires in one hour. If you did not request it, ignore this email.`,
    ).catch((error) => console.warn('[TazBlur] Could not send password reset email:', error));

    if (!mailConfigured()) {
      console.warn(`[TazBlur] Password reset link for ${email}: ${link}`);
    }
  }

  res.json({ ok: true });
});

router.post('/reset', async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const token = typeof body.token === 'string' ? body.token : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidPassword(password)) {
    fail(res, 400, 'weak_password', 'Password must be at least 8 characters with a letter and a number.');
    return;
  }

  const user = token
    ? await users().findOne({
        resetTokenHash: hashToken(token),
        resetExpiresAt: { $gt: new Date() },
      })
    : null;

  if (!user) {
    fail(res, 400, 'unknown', 'This reset link may have expired. Request a new one.');
    return;
  }

  await users().updateOne(
    { _id: user._id },
    {
      $set: { passwordHash: await hashPassword(password) },
      $unset: { resetTokenHash: '', resetExpiresAt: '' },
    },
  );

  res.json({ ok: true });
});

router.post('/resend', async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
  const user = email ? await users().findOne({ email }) : null;

  if (user && !user.emailConfirmed) {
    const token = randomToken();
    await users().updateOne(
      { _id: user._id },
      {
        $set: {
          confirmationTokenHash: hashToken(token),
          confirmationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      },
    );

    await sendMail(
      email,
      'Confirm your TazBlur account',
      `Confirm your email: ${clientUrl('/', { confirmed: '0', token })}\n\nThis link expires in 24 hours.`,
    ).catch((error) => console.warn('[TazBlur] Could not send confirmation email:', error));
  }

  res.json({ ok: true });
});

export default router;
