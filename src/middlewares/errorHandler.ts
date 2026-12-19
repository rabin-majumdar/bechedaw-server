import { Request, Response, NextFunction } from "express";

export class AppError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

export function notFound(req: Request, res: Response) {
    res.status(404).json({ success: false, message: `Route not found: ${req.originalUrl}` });
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
    const status = err.status || (err.code === 11000 ? 409 : 500);
    const message =
        err.code === 11000 ? "A record with this value already exists" : err.message;

    res.status(status).json({
        success: false,
        message: status === 500 ? "Internal server error" : message,
    });
    if (status === 500) console.error(err);
}