import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { paging, str } from "../../utils/query.js";

const notifications = () => getDB().collection("notifications");

export async function list(req: Request, res: Response) {
    const userId = new ObjectId(req.user!.id);
    const { page, limit, skip } = paging(req.query, 15);

    const match: Document = { userId };
    if (str(req.query.unread) === "true") match.isRead = false;

    const [total, unreadCount, data] = await Promise.all([
        notifications().countDocuments(match),
        notifications().countDocuments({ userId, isRead: false }),
        notifications().find(match).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    ]);

    res.json({
        success: true,
        data,
        unreadCount,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
}

export async function markRead(req: Request, res: Response) {
    const r = await notifications().updateOne(
        { _id: toObjectId(req.params.id as string, "notification id"), userId: new ObjectId(req.user!.id) },
        { $set: { isRead: true } }
    );
    if (r.matchedCount === 0) throw new AppError(404, "Notification not found");
    res.json({ success: true });
}

export async function markAllRead(req: Request, res: Response) {
    const r = await notifications().updateMany(
        { userId: new ObjectId(req.user!.id), isRead: false },
        { $set: { isRead: true } }
    );
    res.json({ success: true, updated: r.modifiedCount });
}

export async function remove(req: Request, res: Response) {
    const r = await notifications().deleteOne({
        _id: toObjectId(req.params.id as string, "notification id"),
        userId: new ObjectId(req.user!.id),
    });
    if (r.deletedCount === 0) throw new AppError(404, "Notification not found");
    res.json({ success: true });
}