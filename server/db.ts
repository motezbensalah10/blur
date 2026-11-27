import { MongoClient, ObjectId, type Collection, type Db } from 'mongodb';

export interface UserDoc {
  _id: ObjectId;
  email: string;
  username: string;
  passwordHash: string;
  emailConfirmed: boolean;
  confirmationTokenHash?: string;
  confirmationExpiresAt?: Date;
  resetTokenHash?: string;
  resetExpiresAt?: Date;
  createdAt: Date;
}

export interface ProfileDoc {
  _id: ObjectId;
  username: string;
  best_laps: Record<string, number>;
  unlocked_cars: string[];
  settings: Record<string, unknown>;
  createdAt: Date;
}

let client: MongoClient | null = null;
let database: Db | null = null;

export function getDb(): Db {
  if (!database) throw new Error('MongoDB is not connected.');
  return database;
}

export function users(): Collection<UserDoc> {
  return getDb().collection<UserDoc>('users');
}

export function profiles(): Collection<ProfileDoc> {
  return getDb().collection<ProfileDoc>('profiles');
}

export async function connectDb(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is missing. Add it to .env and restart the server.');
  }

  client = new MongoClient(uri);
  await client.connect();
  database = client.db(process.env.MONGODB_DB || 'tazblur');

  await users().createIndex({ email: 1 }, { unique: true });
  await users().createIndex({ username: 1 }, { unique: true });

  console.info(`[TazBlur] Connected to MongoDB database "${database.databaseName}".`);
}

export async function closeDb(): Promise<void> {
  await client?.close();
  client = null;
  database = null;
}

export async function ensureProfile(userId: ObjectId, username: string): Promise<ProfileDoc> {
  const existing = await profiles().findOne({ _id: userId });
  if (existing) return existing;

  const doc: ProfileDoc = {
    _id: userId,
    username,
    best_laps: {},
    unlocked_cars: [],
    settings: {},
    createdAt: new Date(),
  };

  try {
    await profiles().insertOne(doc);
  } catch {
    const raced = await profiles().findOne({ _id: userId });
    if (raced) return raced;
    throw new Error('Could not create the player profile.');
  }

  return doc;
}
