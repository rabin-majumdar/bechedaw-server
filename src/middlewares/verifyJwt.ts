import { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { env } from "../config/env.js";
import { getDB } from "../config/db.js";
import { AppError } from "./errorHandler.js";

export type Role = "admin" | "user" | "seller";

export interface AuthUser {
    id: string;
    email: string;
    name: string;
    role: Role;
    sellerStatus?: "pending" | "approved" | "rejected";
}

declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}
const JWKS = createRemoteJWKSet(new URL("/api/auth/jwks", env.authUrl));
console.log("JWKS URL =", new URL("/api/auth/jwks", env.authUrl).href);

export async function verifyJwt(req: Request, _res: Response, next: NextFunction) {
    try {
        const header = req.headers.authorization;
        if (!header?.startsWith("Bearer ")) {
            throw new AppError(401, "Authentication required");
        }

        let sub: string | undefined;
        try {
            const { payload } = await jwtVerify(header.slice(7), JWKS, {
                issuer: env.authUrl,
                audience: env.authUrl,
            });
            sub = payload.sub;
        } catch (e) {
            console.error("JWT verify failed:", e);
            throw new AppError(401, "Invalid or expired token");
        }
        if (!sub) throw new AppError(401, "Invalid token");
        const filter = ObjectId.isValid(sub) ? { _id: new ObjectId(sub) } : { id: sub };
        const doc = await getDB().collection("users").findOne(filter);

        if (!doc) throw new AppError(401, "User no longer exists");
        if (doc.isBanned) throw new AppError(403, "Your account has been banned");

        req.user = {
            id: String(doc._id),
            email: doc.email,
            name: doc.name,
            role: doc.role ?? "user",
            sellerStatus: doc.sellerStatus,
        };
        next();
    } catch (err) {
        next(err);
    }
}