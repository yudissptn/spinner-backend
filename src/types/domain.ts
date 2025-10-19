export const ERROR_CODES = [
  'ROOM_NOT_FOUND',
  'INVALID_TOKEN',
  'FORBIDDEN',
  'VALIDATION_FAILED',
  'CONFLICT_SPIN_IN_PROGRESS',
  'NO_OPTIONS',
  'RATE_LIMITED',
  'INTERNAL_ERROR'
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type User = {
  id: string;
  displayName: string;
  originalDisplayName: string;
  isAdmin: boolean;
};

export type UserDirectory = Record<string, User>;

export type Room = {
  id: string;
  adminToken: string;
  options: string[];
  users: UserDirectory;
  removeOnSelect: boolean;
  lastActivity: number;
  spinInProgress: boolean;
};

export type RoomSnapshot = {
  roomId: string;
  options: string[];
  users: User[];
  removeOnSelect: boolean;
  ts: number;
};

export type SpinResult = {
  seed: number;
  selectedIndex: number;
  selectedValue: string;
  ts: number;
};
