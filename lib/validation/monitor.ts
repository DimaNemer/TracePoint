import { z } from "zod";

export const HTTP_METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
] as const;

const BODY_ALLOWED_METHODS = ["POST", "PUT", "PATCH"];

const BLOCKED_HEADERS = [
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "upgrade",
  "proxy-authorization",
  "proxy-connection",
  "keep-alive",
  "te",
  "trailer",
  "expect",
  "proxy-authenticate",
  "proxy-authentication-info",
];

const headersSchema = z
  .record(z.string(), z.string())
  .superRefine((headers, ctx) => {
    const entries = Object.entries(headers);
    const seen = new Set<string>();

    // Maximum number of headers
    if (entries.length > 20) {
      ctx.addIssue({
        code: "custom",
        message: "A maximum of 20 headers is allowed",
      });
    }

    // Maximum combined header size: 8 KB
    const totalHeaderBytes = entries.reduce(
      (total, [name, value]) =>
        total +
        Buffer.byteLength(name, "utf8") +
        Buffer.byteLength(value, "utf8") +
        4,
      0
    );

    if (totalHeaderBytes > 8 * 1024) {
      ctx.addIssue({
        code: "custom",
        message: "Total custom headers must not exceed 8 KB",
      });
    }

    for (const [name, value] of entries) {
      const normalizedName = name.toLowerCase();

      // Validate header name format
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
        ctx.addIssue({
          code: "custom",
          message: "Invalid header name",
          path: [name],
        });
      }

      // Maximum header name length
      if (name.length > 128) {
        ctx.addIssue({
          code: "custom",
          message: "Header name is too long",
          path: [name],
        });
      }

      // Reject restricted headers
      if (BLOCKED_HEADERS.includes(normalizedName)) {
        ctx.addIssue({
          code: "custom",
          message: "This header is not allowed",
          path: [name],
        });
      }

      // Prevent case-insensitive duplicate headers
      if (seen.has(normalizedName)) {
        ctx.addIssue({
          code: "custom",
          message: "Duplicate header name",
          path: [name],
        });
      }

      seen.add(normalizedName);

      // Reject unsupported characters
      if (/[^\x09\x20-\x7E\x80-\xFF]/.test(value)) {
        ctx.addIssue({
          code: "custom",
          message: "Invalid header value",
          path: [name],
        });
      }

      // Maximum individual header value size: 4 KB
      if (Buffer.byteLength(value, "utf8") > 4096) {
        ctx.addIssue({
          code: "custom",
          message: "Header value is too long",
          path: [name],
        });
      }
    }
  });

export const createMonitorSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Monitor name is required")
      .max(100, "Monitor name is too long"),

    url: z
      .string()
      .trim()
      .max(2048, "URL is too long")
      .url("Please enter a valid URL")
      .refine((value) => {
        try {
          const url = new URL(value);

          return (
            url.protocol === "https:" &&
            !url.username &&
            !url.password
          );
        } catch {
          return false;
        }
      }, "Only HTTPS URLs without embedded credentials are allowed"),

    method: z.enum(HTTP_METHODS).default("GET"),

    expectedStatuses: z
      .array(z.number().int().min(100).max(599))
      .min(1)
      .max(500)
      .default(
        Array.from({ length: 100 }, (_, i) => 200 + i)
      ),

    headers: headersSchema.optional(),

    body: z
      .json()
      .refine(
        (value) =>
          Buffer.byteLength(
            JSON.stringify(value),
            "utf8"
          ) <= 16384,
        "Request body must not exceed 16 KB"
      )
      .optional(),
      emailNotificationsEnabled: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.body !== undefined &&
      !BODY_ALLOWED_METHODS.includes(data.method)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Request body is not allowed for this HTTP method",
        path: ["body"],
      });
    }
  });

export type CreateMonitorInput = z.infer<
  typeof createMonitorSchema
>;
const headersUpdateSchema = z.discriminatedUnion(
  "action",
  [
    z.object({
      action: z.literal("keep"),
    }).strict(),

    z.object({
      action: z.literal("clear"),
    }).strict(),

    z.object({
      action: z.literal("replace"),
      value: headersSchema,
    }).strict(),
  ]
);

const bodyUpdateSchema = z.discriminatedUnion(
  "action",
  [
    z.object({
      action: z.literal("keep"),
    }).strict(),

    z.object({
      action: z.literal("clear"),
    }).strict(),

    z.object({
      action: z.literal("replace"),

      value: z.json().refine(
        (value) =>
          Buffer.byteLength(
            JSON.stringify(value),
            "utf8"
          ) <= 16384,

        "Request body must not exceed 16 KB"
      ),
    }).strict(),
  ]
);

export const updateMonitorSchema = z
  .object({
    settingsVersion: z
      .number()
      .int()
      .min(1)
      .max(Number.MAX_SAFE_INTEGER - 1),

    name: createMonitorSchema.shape.name,

    url: createMonitorSchema.shape.url.optional(),

    method: z.enum(HTTP_METHODS),

    expectedStatuses: z
      .array(z.number().int().min(100).max(599))
      .min(1)
      .max(500),

    emailNotificationsEnabled: z.boolean(),

    headersUpdate: headersUpdateSchema,

    bodyUpdate: bodyUpdateSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.bodyUpdate.action === "replace" &&
      !BODY_ALLOWED_METHODS.includes(data.method)
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "Request body is not allowed for this HTTP method",
        path: ["bodyUpdate"],
      });
    }
  });

export type UpdateMonitorInput = z.infer<
  typeof updateMonitorSchema
>;