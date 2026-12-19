import { z } from "zod";

const base = z.object({
    name: z.string().trim().min(2, "must be at least 2 characters").max(50),
    description: z.string().trim().max(300),
    image: z.string().trim().url("must be a valid URL").or(z.literal("")),
    isActive: z.boolean(),
});

export const createCategorySchema = base.partial({
    description: true,
    image: true,
    isActive: true,
});
export const updateCategorySchema = base.partial();