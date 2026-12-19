import { Request, Response, NextFunction } from "express";
import { AppError } from "./errorHandler.js";
import { Role } from "./verifyJwt.js";

export const requireRole =
    (...roles: Role[]) =>
        (req: Request, _res: Response, next: NextFunction) => {
            if (!req.user) return next(new AppError(401, "Authentication required"));
            if (!roles.includes(req.user.role)) {
                return next(new AppError(403, "You do not have permission to access this resource"));
            }
            next();
        };

export function requireApprovedSeller(req: Request, _res: Response, next: NextFunction) {
    if (!req.user) return next(new AppError(401, "Authentication required"));
    if (req.user.role !== "seller") {
        return next(new AppError(403, "Seller access only"));
    }
    if (req.user.sellerStatus !== "approved") {
        return next(new AppError(403, "Your seller account is not approved yet"));
    }
    next();
}