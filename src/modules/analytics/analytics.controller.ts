import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import { getDB } from "../../config/db.js";

const MONTHS = 6;
const monthOf = (field: string): Document => ({ $dateToString: { format: "%Y-%m", date: field } });

function lastMonths(n = MONTHS) {
    const now = new Date();
    return Array.from({ length: n }, (_, i) => {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1 - i), 1));
        return {
            key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
            label: d.toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }),
        };
    });
}

const sinceDate = (n = MONTHS) => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1), 1));
};

function series(rows: Document[], fields: string[]) {
    const byKey = new Map(rows.map((r) => [r._id as string, r]));
    return lastMonths().map(({ key, label }) => {
        const row = byKey.get(key);
        return {
            month: label,
            ...Object.fromEntries(fields.map((f) => [f, (row?.[f] as number) ?? 0])),
        };
    });
}

const counts = (rows: Document[]): Record<string, number> =>
    Object.fromEntries(rows.map((r) => [String(r._id), r.count as number]));
const countList = (rows: Document[]) => rows.map((r) => ({ status: r._id as string, count: r.count as number }));


export async function user(req: Request, res: Response) {
    const db = getDB();
    const buyerId = new ObjectId(req.user!.id);
    const since = sinceDate();

    const [[o], [r], profile] = await Promise.all([
        db.collection("orders").aggregate([
            { $match: { buyerId } },
            {
                $facet: {
                    totals: [
                        { $match: { paymentStatus: { $in: ["paid", "refunded"] } } },
                        {
                            $group: {
                                _id: null,
                                totalOrders: { $sum: 1 },
                                totalSpent: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] } },
                            },
                        },
                    ],
                    awaitingPayment: [{ $match: { status: "pending", paymentStatus: "unpaid" } }, { $count: "n" }],
                    monthly: [
                        { $match: { paymentStatus: "paid", paidAt: { $gte: since } } },
                        { $group: { _id: monthOf("$paidAt"), total: { $sum: "$amount" }, orders: { $sum: 1 } } },
                    ],
                    byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
                    recent: [
                        { $sort: { createdAt: -1 } },
                        { $limit: 5 },
                        { $project: { listingSnapshot: 1, amount: 1, status: 1, paymentStatus: 1, createdAt: 1 } },
                    ],
                },
            },
        ]).toArray(),
        db.collection("reviews").aggregate([
            { $match: { reviewerId: buyerId } },
            {
                $facet: {
                    count: [{ $count: "n" }],
                    recent: [
                        { $sort: { createdAt: -1 } },
                        { $limit: 3 },
                        { $project: { rating: 1, comment: 1, listingTitle: 1, createdAt: 1 } },
                    ],
                },
            },
        ]).toArray(),
        db.collection("users").findOne({ _id: buyerId }, { projection: { wishlist: 1 } }),
    ]);

    res.json({
        success: true,
        data: {
            totalOrders: o.totals[0]?.totalOrders ?? 0,
            totalSpent: o.totals[0]?.totalSpent ?? 0,
            awaitingPayment: o.awaitingPayment[0]?.n ?? 0,
            wishlistCount: Array.isArray(profile?.wishlist) ? profile.wishlist.length : 0,
            reviewCount: r.count[0]?.n ?? 0,
            monthly: series(o.monthly, ["total", "orders"]),
            byStatus: countList(o.byStatus),
            recentOrders: o.recent,
            recentReviews: r.recent,
        },
    });
}

export async function seller(req: Request, res: Response) {
    const db = getDB();
    const sellerId = new ObjectId(req.user!.id);
    const since = sinceDate();

    const [[l], [o], [rv]] = await Promise.all([
        db.collection("listings").aggregate([
            { $match: { sellerId, isDeleted: { $ne: true } } },
            {
                $facet: {
                    byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
                    views: [{ $group: { _id: null, total: { $sum: "$views" } } }],
                    categories: [
                        { $group: { _id: "$categoryId", count: { $sum: 1 } } },
                        { $sort: { count: -1 } },
                        { $limit: 5 },
                        { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } },
                        { $project: { _id: 0, count: 1, name: { $ifNull: [{ $arrayElemAt: ["$c.name", 0] }, "Unknown"] } } },
                    ],
                },
            },
        ]).toArray(),
        db.collection("orders").aggregate([
            { $match: { sellerId } },
            {
                $facet: {
                    totals: [
                        { $match: { paymentStatus: "paid" } },
                        { $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: "$amount" } } },
                    ],
                    pendingShipments: [{ $match: { status: "confirmed" } }, { $count: "n" }],
                    monthly: [
                        { $match: { paymentStatus: "paid", paidAt: { $gte: since } } },
                        { $group: { _id: monthOf("$paidAt"), revenue: { $sum: "$amount" }, orders: { $sum: 1 } } },
                    ],
                    recent: [
                        { $match: { paymentStatus: { $in: ["paid", "refunded"] } } },
                        { $sort: { createdAt: -1 } },
                        { $limit: 5 },
                        { $lookup: { from: "users", localField: "buyerId", foreignField: "_id", as: "buyer" } },
                        { $unwind: { path: "$buyer", preserveNullAndEmptyArrays: true } },
                        {
                            $project: {
                                listingSnapshot: 1, amount: 1, status: 1, paymentStatus: 1, createdAt: 1,
                                buyer: { _id: "$buyer._id", name: "$buyer.name" },
                            },
                        },
                    ],
                },
            },
        ]).toArray(),
        db.collection("reviews").aggregate([
            { $match: { sellerId } },
            { $group: { _id: null, count: { $sum: 1 }, average: { $avg: "$rating" } } },
        ]).toArray().then((rows) => [rows[0] ?? { count: 0, average: 0 }]),
    ]);

    const by = counts(l.byStatus);
    const total = Object.values(by).reduce((s, n) => s + n, 0);

    res.json({
        success: true,
        data: {
            listings: {
                total,
                active: by.approved ?? 0,
                pending: by.pending ?? 0,
                sold: by.sold ?? 0,
                rejected: by.rejected ?? 0,
            },
            totalViews: l.views[0]?.total ?? 0,
            totalOrders: o.totals[0]?.orders ?? 0,
            totalRevenue: o.totals[0]?.revenue ?? 0,
            pendingShipments: o.pendingShipments[0]?.n ?? 0,
            rating: { count: rv.count, average: Math.round((rv.average ?? 0) * 10) / 10 },
            monthly: series(o.monthly, ["revenue", "orders"]),
            statusDistribution: [
                { status: "active", count: by.approved ?? 0 },
                { status: "pending", count: by.pending ?? 0 },
                { status: "sold", count: by.sold ?? 0 },
                { status: "rejected", count: by.rejected ?? 0 },
            ],
            topCategories: l.categories,
            recentOrders: o.recent,
        },
    });
}

export async function admin(_req: Request, res: Response) {
    const db = getDB();
    const since = sinceDate();

    const [[u], [l], [o], [a], topCategories, topSellers] = await Promise.all([
        db.collection("users").aggregate([
            {
                $facet: {
                    byRole: [{ $group: { _id: "$role", count: { $sum: 1 } } }],
                    sellerStatus: [{ $match: { role: "seller" } }, { $group: { _id: "$sellerStatus", count: { $sum: 1 } } }],
                    banned: [{ $match: { isBanned: true } }, { $count: "n" }],
                },
            },
        ]).toArray(),
        db.collection("listings").aggregate([
            { $match: { isDeleted: { $ne: true } } },
            {
                $facet: {
                    byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
                    monthly: [
                        { $match: { createdAt: { $gte: since } } },
                        { $group: { _id: monthOf("$createdAt"), listings: { $sum: 1 } } },
                    ],
                },
            },
        ]).toArray(),
        db.collection("orders").aggregate([
            {
                $facet: {
                    totals: [
                        { $match: { paymentStatus: { $in: ["paid", "refunded"] } } },
                        {
                            $group: {
                                _id: null,
                                orders: { $sum: 1 },
                                revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] } },
                                refunded: { $sum: { $cond: [{ $eq: ["$paymentStatus", "refunded"] }, 1, 0] } },
                            },
                        },
                    ],
                    refundRequests: [{ $match: { "refundRequest.status": "requested" } }, { $count: "n" }],
                    monthly: [
                        { $match: { paymentStatus: "paid", paidAt: { $gte: since } } },
                        { $group: { _id: monthOf("$paidAt"), revenue: { $sum: "$amount" }, orders: { $sum: 1 } } },
                    ],
                },
            },
        ]).toArray(),
        db.collection("sellerApplications").aggregate([
            {
                $facet: {
                    pending: [{ $match: { status: "pending" } }, { $count: "n" }],
                    monthly: [
                        { $match: { createdAt: { $gte: since } } },
                        {
                            $group: {
                                _id: monthOf("$createdAt"),
                                applications: { $sum: 1 },
                                approved: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
                                rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
                            },
                        },
                    ],
                },
            },
        ]).toArray(),
        db.collection("listings").aggregate([
            { $match: { status: "approved", isDeleted: { $ne: true } } },
            { $group: { _id: "$categoryId", count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 6 },
            { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } },
            { $project: { _id: 0, count: 1, name: { $ifNull: [{ $arrayElemAt: ["$c.name", 0] }, "Unknown"] } } },
        ]).toArray(),
        db.collection("orders").aggregate([
            { $match: { paymentStatus: "paid" } },
            { $group: { _id: "$sellerId", revenue: { $sum: "$amount" }, orders: { $sum: 1 } } },
            { $sort: { revenue: -1 } },
            { $limit: 5 },
            { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "s" } },
            {
                $project: {
                    revenue: 1, orders: 1,
                    name: { $ifNull: [{ $arrayElemAt: ["$s.businessName", 0] }, { $arrayElemAt: ["$s.name", 0] }] },
                },
            },
        ]).toArray(),
    ]);

    const roles = counts(u.byRole);
    const sellerStatus = counts(u.sellerStatus);
    const byListing = counts(l.byStatus);
    const listingTotal = Object.values(byListing).reduce((s, n) => s + n, 0);

    const listingTrend = series(l.monthly, ["listings"]);
    const orderTrend = series(o.monthly, ["revenue", "orders"]);
    const appTrend = series(a.monthly, ["applications", "approved", "rejected"]);

    res.json({
        success: true,
        data: {
            users: { total: (roles.user ?? 0) + (roles.seller ?? 0), buyers: roles.user ?? 0, banned: u.banned[0]?.n ?? 0 },
            sellers: {
                total: (sellerStatus.pending ?? 0) + (sellerStatus.approved ?? 0),
                pending: sellerStatus.pending ?? 0,
                approved: sellerStatus.approved ?? 0,
                rejected: sellerStatus.rejected ?? 0,
            },
            listings: {
                total: listingTotal,
                active: byListing.approved ?? 0,
                pending: byListing.pending ?? 0,
                sold: byListing.sold ?? 0,
                rejected: byListing.rejected ?? 0,
            },
            orders: { total: o.totals[0]?.orders ?? 0, refunded: o.totals[0]?.refunded ?? 0, refundRequests: o.refundRequests[0]?.n ?? 0 },
            revenue: o.totals[0]?.revenue ?? 0,
            pendingApplications: a.pending[0]?.n ?? 0,
            trends: listingTrend.map((row, i) => ({ ...row, ...orderTrend[i], ...appTrend[i], month: row.month })),
            statusDistribution: [
                { status: "active", count: byListing.approved ?? 0 },
                { status: "pending", count: byListing.pending ?? 0 },
                { status: "sold", count: byListing.sold ?? 0 },
                { status: "rejected", count: byListing.rejected ?? 0 },
            ],
            topCategories,
            topSellers,
        },
    });
}