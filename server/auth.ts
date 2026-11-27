import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import type { NextFunction, Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { users, type UserDoc } from './db.js';

export interface AuthRequest extends Request {
  user?: UserDoc;
}

export function publicUser(user: UserDoc): Record<string, unknown> {
  return {
    id: user._id.toHexString(),
    email: user.email,
    username: user.username,
  };
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

export function isValidUsername(value: string): boolean {
  return /^[A-Za-z0-9_]{3,16}$/.test(value);
}

export function isValidPassword(value: string): boolean {
  return value.length >= 8 && value.length <= 128 && /[A-Za-z]/.test(value) && /\d/.test(value);
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function randomToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signSession(userId: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is missing. Add it to .env and restart the server.');
  }
  return jwt.sign({ sub: userId }, secret, { expiresIn: '30d' });
}

function sessionUserId(token: string): string | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;

  try {
    const payload = jwt.verify(token, secret);
    if (typeof payload === 'string') return null;
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

export function mailConfigured(): boolean {
  return Boolean(process.env.MAIL_HOST && process.env.MAIL_FROM);
}

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const host = process.env.MAIL_HOST;
  const from = process.env.MAIL_FROM;

  if (!host || !from) {
    console.warn(`[TazBlur] Mail is not configured. Message for ${to}: ${subject}`);
    return;
  }

  const port = Number(process.env.MAIL_PORT || 587);
  const user = process.env.MAIL_USER;
  const pass = process.env.MAIL_PASS;

  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user && pass ? { user, pass } : undefined,
  });

  await transport.sendMail({ from, to, subject, text });
}

function baseUrl(raw: string | undefined, fallback: string, path: string): URL {
  let url: URL;
  try {
    url = new URL(raw || fallback);
  } catch {
    url = new URL(fallback);
  }

  url.hash = '';
  url.pathname = path;
  return url;
}

function withParams(url: URL, params: Record<string, string>): string {
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export function clientUrl(path: string, params: Record<string, string>): string {
  return withParams(baseUrl(process.env.CLIENT_URL, 'http://localhost:5173', path), params);
}

export function apiUrl(path: string, params: Record<string, string>): string {
  const fallback = new URL('/api', process.env.CLIENT_URL || 'http://localhost:5173').toString();
  const base = baseUrl(process.env.PUBLIC_API_URL, fallback, '');
  base.pathname = `${base.pathname.replace(/\/$/, '')}${path}`;
  return withParams(base, params);
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const userId = token ? sessionUserId(token) : null;

  if (!userId || !ObjectId.isValid(userId)) {
    res.status(401).json({ error: { code: 'invalid_credentials', message: 'Please sign in again.' } });
    return;
  }

  try {
    const user = await users().findOne({ _id: new ObjectId(userId) });
    if (!user) {
      res.status(401).json({ error: { code: 'invalid_credentials', message: 'Please sign in again.' } });
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
