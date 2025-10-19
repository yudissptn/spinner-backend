import { z } from 'zod';

import { config } from '../config.js';

const displayNamePattern = /^[A-Za-z0-9 _\-.]+$/u;

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, 'Display name must be at least 2 characters.')
  .max(32, 'Display name must be 32 characters or fewer.')
  .regex(
    displayNamePattern,
    'Display name may include letters, numbers, spaces, underscores, hyphens, or periods.',
  );

const optionSchema = z
  .string()
  .trim()
  .min(1, 'Option text cannot be empty.')
  .max(64, 'Option text must be 64 characters or fewer.');

export const optionsSchema = z
  .array(optionSchema)
  .min(1, 'At least one option is required.')
  .max(config.limits.maxOptions, `Options cannot exceed ${config.limits.maxOptions}.`)
  .superRefine((options, ctx) => {
    const seen = new Set<string>();
    options.forEach((option, index) => {
      const normalized = option.toLocaleLowerCase();
      if (seen.has(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Options must be unique (case-insensitive).',
          path: [index]
        });
      } else {
        seen.add(normalized);
      }
    });
  });

export const roomIdSchema = z
  .string()
  .trim()
  .min(6, 'Room ID must be at least 6 characters.')
  .max(64, 'Room ID must be 64 characters or fewer.');

export const adminTokenSchema = z
  .string()
  .trim()
  .min(8, 'Admin token must be at least 8 characters.')
  .max(128, 'Admin token must be 128 characters or fewer.');

export const removeOnSelectSchema = z.boolean();

export const seedSchema = z
  .number()
  .int()
  .min(0, 'Seed must be a positive integer.')
  .max(0xffffffff, 'Seed must be a 32-bit unsigned integer.');

export const createRoomSchema = z
  .object({
    options: optionsSchema.optional(),
    removeOnSelect: removeOnSelectSchema.optional()
  })
  .strict();

export const joinRoomSchema = z
  .object({
    roomId: roomIdSchema,
    displayName: displayNameSchema,
    adminToken: adminTokenSchema.optional()
  })
  .strict();

export const updateOptionsSchema = z
  .object({
    roomId: roomIdSchema,
    options: optionsSchema
  })
  .strict();

export const setRemoveOnSelectSchema = z
  .object({
    roomId: roomIdSchema,
    removeOnSelect: removeOnSelectSchema
  })
  .strict();

export const startSpinSchema = z
  .object({
    roomId: roomIdSchema,
    seed: seedSchema
  })
  .strict();

export const requestStateSchema = z
  .object({
    roomId: roomIdSchema
  })
  .strict();
