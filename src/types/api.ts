import type { ErrorCode, RoomSnapshot, SpinResult, User } from './domain.js';

export type ErrorEnvelope = {
  error: {
    code: ErrorCode;
    message: string;
  };
};

export type HealthResponse = {
  status: 'ok';
};

export type CreateRoomRequest = {
  options?: string[];
  removeOnSelect?: boolean;
};

export type CreateRoomResponse = {
  roomId: string;
  adminToken: string;
};

export type JoinRoomRequest = {
  roomId: string;
  displayName: string;
  adminToken?: string;
};

export type UpdateOptionsRequest = {
  roomId: string;
  options: string[];
};

export type SetRemoveOnSelectRequest = {
  roomId: string;
  removeOnSelect: boolean;
};

export type StartSpinRequest = {
  roomId: string;
  seed: number;
};

export type RequestStatePayload = {
  roomId: string;
};

export type UserJoinedPayload = {
  user: User;
};

export type UserLeftPayload = {
  userId: string;
};

export type StateUpdatePayload = RoomSnapshot;

export type SpinStartedPayload = {
  seed: number;
  ts: number;
};

export type SpinResultPayload = SpinResult;
