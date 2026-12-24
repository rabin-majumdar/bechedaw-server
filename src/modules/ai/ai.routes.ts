import { Router, Request, Response, NextFunction } from "express";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { chatSchema } from "./ai.schema.js";
import { chat } from "./ai.controller.js";

const router = Router();

const hits = new Map<string, number[]>();

function rateLimit(max: number, windowMs: number) {
    return (req: Request, _res: Response, next: NextFunction) => {
        const key = req.ip ?? "unknown";
        const now = Date.now();
        const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
        if (recent.length >= max) {
            return next(new AppError(429, "You are sending messages too fast. Please wait a moment and try again."));
        }
        recent.push(now);
        hits.set(key, recent);
        if (hits.size > 5000) hits.clear();
        next();
    };
}

router.post("/chat", rateLimit(20, 10 * 60 * 1000), validate(chatSchema), asyncHandler(chat));

export default router;