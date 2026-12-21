import { z } from "zod";

export const checkoutSchema = z.object({
    listingId: z.string().regex(/^[a-f\d]{24}$/i, "invalid listing"),
    shippingAddress: z.object({
        fullName: z.string().trim().min(2, "is required").max(80),
        phone: z
            .string()
            .trim()
            .regex(/^(?:\+?88)?01[3-9]\d{8}$/, "must be a valid Bangladeshi mobile number"),
        address: z.string().trim().min(8, "must be at least 8 characters").max(250),
        city: z.string().trim().min(2, "is required").max(60),
    }),
});

export const reasonSchema = z.object({
    reason: z.string().trim().min(5, "must be at least 5 characters").max(300),
});