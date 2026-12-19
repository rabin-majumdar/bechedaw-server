import { Request, Response, NextFunction } from "express";
import { ZodType } from "zod";
import { AppError } from "./errorHandler.js";

export const validate =
    (schema: ZodType) => (req: Request, _res: Response, next: NextFunction) => {
        const result = schema.safeParse(req.body);
        if (!result.success) {
            const issue = result.error.issues[0];
            const field = issue.path.join(".");
            return next(new AppError(400, field ? `${field}: ${issue.message}` : issue.message));
        }
        req.body = result.data;
        next();
    };