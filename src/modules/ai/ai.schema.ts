import { z } from "zod";

export const chatSchema = z
    .object({
        messages: z
            .array(
                z.object({
                    role: z.enum(["user", "assistant"]),
                    content: z.string().trim().min(1, "cannot be empty").max(600, "is too long"),
                })
            )
            .min(1, "at least one message is required")
            .max(20),
    })
    .refine((d) => d.messages[d.messages.length - 1].role === "user", {
        message: "the last message must be from the user",
        path: ["messages"],
    });