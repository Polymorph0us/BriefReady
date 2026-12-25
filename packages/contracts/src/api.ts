import { z } from 'zod';
import { ProvenanceSchema, VagueTermFilterSchema } from './schema';

export const RoleSchema = z.enum(['owner', 'admin', 'member', 'viewer']);
export type Role = z.infer<typeof RoleSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const PaginationQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function paginatedResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    items: z.array(itemSchema),
    nextCursor: z.string().nullable(),
  });
}

export const RegisterRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(100),
  orgName: z.string().min(1).max(100),
});

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

export const AuthUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  orgId: z.string(),
  orgName: z.string(),
  role: RoleSchema,
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const CreateProjectRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  templateHint: VagueTermFilterSchema.default('auto'),
});

export const ProjectDtoSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  templateHint: VagueTermFilterSchema,
  version: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProjectDto = z.infer<typeof ProjectDtoSchema>;

export const UpdateProjectRequestSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  templateHint: VagueTermFilterSchema.optional(),
});

export const CreateSourceRequestSchema = z.object({
  provenance: ProvenanceSchema.default('request'),
  text: z.string().trim().min(10).max(10_000),
  author: z.string().max(100).optional(),
  analyze: z.boolean().default(true),
});

export const SourceDtoSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  orgId: z.string(),
  provenance: ProvenanceSchema,
  text: z.string(),
  author: z.string().nullable(),
  createdAt: z.string(),
  runId: z.string().nullable().optional(),
  jobId: z.string().nullable().optional(),
});
export type SourceDto = z.infer<typeof SourceDtoSchema>;
