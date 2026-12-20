import { z } from "zod";

export const banSchema = z.object({ isBanned: z.boolean() });

export const sellerStatusSchema = z.object({
    sellerStatus: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(300).optional(),
});