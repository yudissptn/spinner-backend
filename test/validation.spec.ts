import { describe, it, expect } from 'vitest';

import {
  displayNameSchema,
  optionsSchema,
  roomIdSchema,
  adminTokenSchema,
  seedSchema
} from '../src/validation/schemas.js';

describe('validation schemas', () => {
  describe('displayNameSchema', () => {
    it('accepts valid display names', () => {
      const result = displayNameSchema.safeParse('Alice_123');
      expect(result.success).toBe(true);
    });

    it('rejects names that are too short', () => {
      const result = displayNameSchema.safeParse('A');
      expect(result.success).toBe(false);
    });

    it('rejects names with invalid characters', () => {
      const result = displayNameSchema.safeParse('Alice😃');
      expect(result.success).toBe(false);
    });
  });

  describe('optionsSchema', () => {
    it('rejects duplicate options (case-insensitive)', () => {
      const result = optionsSchema.safeParse(['Option', ' option ', 'New Value']);
      expect(result.success).toBe(false);
    });

    it('fails when options are empty', () => {
      const result = optionsSchema.safeParse([]);
      expect(result.success).toBe(false);
    });
  });

  describe('roomIdSchema', () => {
    it('accepts basic room ids', () => {
      const result = roomIdSchema.safeParse('room-1234');
      expect(result.success).toBe(true);
    });
  });

  describe('adminTokenSchema', () => {
    it('rejects too short tokens', () => {
      const result = adminTokenSchema.safeParse('short');
      expect(result.success).toBe(false);
    });
  });

  describe('seedSchema', () => {
    it('accepts upper bound seed', () => {
      const result = seedSchema.safeParse(0xffffffff);
      expect(result.success).toBe(true);
    });

    it('rejects negative seeds', () => {
      const result = seedSchema.safeParse(-1);
      expect(result.success).toBe(false);
    });
  });
});
