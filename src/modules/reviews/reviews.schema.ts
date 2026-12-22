import { z } from "zod";

export const createReviewSchema = z.object({
    orderId: z.string().regex(/^[a-f\d]{24}$/i, "invalid order"),
    rating: z
        .number("must be a number")
        .int("must be a whole number")
        .min(1, "must be between 1 and 5")
        .max(5, "must be between 1 and 5"),
    comment: z.string().trim().min(5, "must be at least 5 characters").max(500),
});