import { z } from "zod";

export const historyQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20),

  cursor: z.iso.datetime().optional(),
});

export const analyticsQuerySchema = z.object({
  period: z.enum(["24h", "7d", "30d"]).default("24h"),
});

export type HistoryQuery = z.infer<
  typeof historyQuerySchema
>;

export type AnalyticsQuery = z.infer<
  typeof analyticsQuerySchema
>;
export const incidentHistoryQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20),

  cursor: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[a-f0-9]{24}$/
    )
    .refine(
      (value) =>
        z.iso.datetime().safeParse(
          value.split("_")[0]
        ).success
    )
    .optional(),
});

export type IncidentHistoryQuery = z.infer<
  typeof incidentHistoryQuerySchema
>;


export const workspaceIncidentQuerySchema =
  incidentHistoryQuerySchema.extend({
    status: z.enum([
      "OPEN",
      "RESOLVED",
      "CLOSED_UNVERIFIED",
    ]).optional(),
  });

export type WorkspaceIncidentQuery =
  z.infer<typeof workspaceIncidentQuerySchema>;