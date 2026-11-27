// Data shapes shared by auth services, guest storage and the UI.

export type BestLaps = Record<string, number>;

export interface AuthUser {
  id: string;
  email: string;
  username: string;
}

export interface Session {
  user: AuthUser;
  access_token: string;
}

export interface Profile {
  id: string;
  username: string;
  best_laps: BestLaps;
  unlocked_cars: string[];
  settings: unknown;
  created_at: string;
}

export interface GuestProfile {
  id: string;
  username: string;
  best_laps: BestLaps;
  unlocked_cars: string[];
  settings: unknown;
  created_at: string;
}

export type ProfilePatch = Partial<
  Pick<Profile, 'username' | 'best_laps' | 'unlocked_cars' | 'settings'>
>;

export interface SaveResult {
  profile: Profile;
  synced: boolean;
}

export interface LapProgress {
  trackId: string;
  lapSeconds: number;
}
