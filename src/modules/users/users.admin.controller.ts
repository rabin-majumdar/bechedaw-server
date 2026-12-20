import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { escapeRegex, paging, str } from "../../utils/query.js";
import { createNotification } from "../notifications/notifications.service.js";

const users = () => getDB().collection("users");
const apps = () => getDB().collection("sellerApplications");

const ROLES = ["user", "seller", "admin"];
const SELLER_STATUSES = ["pending", "approved", "rejected"];

export async function list(req: Request, res: Response) {
    const { page, limit, skip } = paging(req.query);
    const q = req.query;
    const match: Document = {};

    const role = str(q.role);
    if (role) {
        if (!ROLES.includes(role)) throw new AppError(400, "Invalid role");
        match.role = role;
    }
    const sellerStatus = str(q.sellerStatus);
    if (sellerStatus) {
        if (!SELLER_STATUSES.includes(sellerStatus)) throw new AppError(400, "Invalid seller status");
        match.sellerStatus = sellerStatus;
    }
    const banned = str(q.banned);
    if (banned === "true") match.isBanned = true;
    if (banned === "false") match.isBanned = { $ne: true };

    const search = str(q.search);
    if (search) {
        const rx = new RegExp(escapeRegex(search), "i");
        match.$or = [{ name: rx }, { email: rx }];
    }

    const [total, data] = await Promise.all([
        users().countDocuments(match),
        users()
            .find(match, {
                projection: {
                    name: 1, email: 1, image: 1, role: 1, sellerStatus: 1, phone: 1,
                    address: 1, businessName: 1, isBanned: 1, createdAt: 1,
                },
            })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .toArray(),
    ]);

    res.json({
        success: true,
        data,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
}

export async function getOne(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "user id");
    const user = await users().findOne({ _id });
    if (!user) throw new AppError(404, "User not found");

    const db = getDB();
    const orders = await db
        .collection("orders")
        .find({ buyerId: _id })
        .sort({ createdAt: -1 })
        .limit(20)
        .toArray();

    let seller: Document | null = null;
    if (user.role === "seller") {
        const [listingStats, sales] = await Promise.all([
            db.collection("listings")
                .aggregate([
                    { $match: { sellerId: _id, isDeleted: { $ne: true } } },
                    { $group: { _id: "$status", count: { $sum: 1 } } },
                ])
                .toArray(),
            db.collection("orders")
                .aggregate([
                    { $match: { sellerId: _id, paymentStatus: "paid" } },
                    { $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: "$amount" } } },
                ])
                .toArray(),
        ]);
        seller = {
            listingsByStatus: Object.fromEntries(listingStats.map((s) => [s._id, s.count])),
            sales: sales[0] ? { orders: sales[0].orders, revenue: sales[0].revenue } : { orders: 0, revenue: 0 },
        };
    }

    res.json({ success: true, data: { user, orders, seller } });
}

export async function setBan(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "user id");
    const { isBanned } = req.body as { isBanned: boolean };

    if (_id.equals(new ObjectId(req.user!.id))) {
        throw new AppError(403, "You cannot ban your own account");
    }
    const target = await users().findOne({ _id });
    if (!target) throw new AppError(404, "User not found");
    if (target.role === "admin") throw new AppError(403, "Administrator accounts cannot be banned");

    await users().updateOne({ _id }, { $set: { isBanned, updatedAt: new Date() } });
    res.json({ success: true, message: isBanned ? "User banned" : "User unbanned" });
}

export async function promote(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "user id");
    const target = await users().findOne({ _id });
    if (!target) throw new AppError(404, "User not found");
    if (target.role === "admin") throw new AppError(409, "Administrators cannot be promoted");
    if (target.role === "seller" && target.sellerStatus === "approved") {
        throw new AppError(409, "This user is already an approved seller");
    }

    await users().updateOne(
        { _id },
        { $set: { role: "seller", sellerStatus: "approved", updatedAt: new Date() } }
    );
    await apps().updateMany(
        { userId: _id, status: "pending" },
        { $set: { status: "approved", reviewedBy: new ObjectId(req.user!.id), reviewedAt: new Date() } }
    );

    await createNotification({
        userId: _id,
        type: "seller_promoted",
        title: "You are now a seller",
        message: "An administrator approved your seller account. You can start listing products.",
        link: "/dashboard/seller",
    });
    res.json({ success: true, message: "User promoted to seller" });
}

export async function setSellerStatus(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "user id");
    const { sellerStatus, reason } = req.body as { sellerStatus: "approved" | "rejected"; reason?: string };

    const target = await users().findOne({ _id });
    if (!target) throw new AppError(404, "User not found");
    if (target.role !== "seller") throw new AppError(400, "Only seller accounts have a seller status");

    await users().updateOne({ _id }, { $set: { sellerStatus, updatedAt: new Date() } });
    await apps().updateMany(
        { userId: _id, status: "pending" },
        {
            $set: {
                status: sellerStatus,
                reviewedBy: new ObjectId(req.user!.id),
                reviewedAt: new Date(),
                ...(sellerStatus === "rejected" ? { rejectionReason: reason ?? "" } : {}),
            },
        }
    );

    await createNotification({
        userId: _id,
        type: `seller_${sellerStatus}`,
        title: sellerStatus === "approved" ? "Seller account approved" : "Seller account suspended",
        message:
            sellerStatus === "approved"
                ? "Your seller account is active. You can manage listings from your dashboard."
                : `Your seller account has been suspended.${reason ? ` Reason: ${reason}` : ""}`,
        link: "/dashboard/seller",
    });
    res.json({ success: true, message: `Seller ${sellerStatus === "approved" ? "approved" : "suspended"}` });
}