import { z } from "zod";

export const banSchema = z.object({ isBanned: z.boolean() });

export const sellerStatusSchema = z.object({
    sellerStatus: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(300).optional(),
});

export const profileSchema = z
    .object({
        name: z.string().trim().min(2, "must be at least 2 characters").max(60),
        image: z.string().trim().url("must be a valid URL"),
        phone: z
            .string()
            .trim()
            .regex(/^(?:\+?88)?01[3-9]\d{8}$/, "must be a valid Bangladeshi mobile number")
            .or(z.literal("")),
        address: z.string().trim().max(250),
        businessName: z.string().trim().min(2, "must be at least 2 characters").max(100),
        businessDescription: z.string().trim().min(20, "must be at least 20 characters").max(1000),
    })
    .partial();