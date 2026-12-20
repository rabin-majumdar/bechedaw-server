import { z } from "zod";

export const CONDITIONS = ["new", "like-new", "used", "refurbished"] as const;

export const createListingSchema = z.object({
    title: z.string().trim().min(5, "must be at least 5 characters").max(100),
    description: z.string().trim().min(20, "must be at least 20 characters").max(2000),
    price: z.number("must be a number").positive("must be greater than 0").max(100000000),
    categoryId: z.string().regex(/^[a-f\d]{24}$/i, "invalid category"),
    condition: z.enum(CONDITIONS),
    location: z.string().trim().min(2, "is required").max(100),
    images: z
        .array(z.string().url("must be valid image URLs"))
        .min(1, "at least one image is required")
        .max(5, "at most 5 images are allowed"),
});

export const updateListingSchema = createListingSchema.partial();

export const statusSchema = z.object({
    status: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(300).optional(),
});

export const featureSchema = z.object({ isFeatured: z.boolean() });