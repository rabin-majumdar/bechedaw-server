import { Request } from "express";

export const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function paging(q: Request["query"], defaultLimit = 10) {
    const page = Math.max(1, parseInt(str(q.page)) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(str(q.limit)) || defaultLimit));
    return { page, limit, skip: (page - 1) * limit };
}