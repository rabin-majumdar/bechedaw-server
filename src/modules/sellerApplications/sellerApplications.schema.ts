import { z } from "zod";

export const applySchema = z.object({
    businessName: z.string().trim().min(2, "must be at least 2 characters").max(100),
    businessDescription: z.string().trim().min(20, "must be at least 20 characters").max(1000),
    nidOrDocument: z.string().trim().url("must be an uploaded document URL"),
});

export const reviewSchema = z.object({
    status: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(300).optional(),
});