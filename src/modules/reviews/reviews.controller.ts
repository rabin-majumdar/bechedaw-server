import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { escapeRegex, paging, str } from "../../utils/query.js";
import { createNotification } from "../notifications/notifications.service.js";

const reviews = () => getDB().collection("reviews");
const orders = () => getDB().collection("orders");

const pageInfo = (page: number, limit: number, total: number) => ({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
});

const withReviewer: Document[] = [
    { $lookup: { from: "users", localField: "reviewerId", foreignField: "_id", as: "reviewer" } },
    { $unwind: { path: "$reviewer", preserveNullAndEmptyArrays: true } },
    { $addFields: { reviewer: { _id: "$reviewer._id", name: "$reviewer.name", image: "$reviewer.image" } } },
];

export async function create(req: Request, res: Response) {
    const user = req.user!;
    if (user.role === "admin") throw new AppError(403, "Administrators cannot write reviews");

    const { orderId, rating, comment } = req.body;
    const order = await orders().findOne({ _id: toObjectId(orderId, "order id") });
    if (!order || String(order.buyerId) !== user.id) throw new AppError(404, "Order not found");
    if (order.status !== "delivered") {
        throw new AppError(409, "You can review an order only after it has been delivered");
    }

    const doc = {
        orderId: order._id,
        reviewerId: new ObjectId(user.id),
        sellerId: order.sellerId,
        listingId: order.listingId,
        listingTitle: order.listingSnapshot?.title ?? "",
        rating,
        comment,
        createdAt: new Date(),
    };

    try {
        const result = await reviews().insertOne(doc);
        await createNotification({
            userId: order.sellerId,
            type: "review_received",
            title: "New review received",
            message: `You received a ${rating}-star review for "${doc.listingTitle}".`,
            link: "/dashboard/seller",
        });
        res.status(201).json({
            success: true,
            message: "Thank you for your review!",
            data: { _id: result.insertedId, ...doc },
        });
    } catch (err) {
        if ((err as { code?: number }).code === 11000) {
            throw new AppError(409, "You have already reviewed this order");
        }
        throw err;
    }
}

export async function mine(req: Request, res: Response) {
    const { page, limit, skip } = paging(req.query);
    const match = { reviewerId: new ObjectId(req.user!.id) };
    const [total, data] = await Promise.all([
        reviews().countDocuments(match),
        reviews().find(match).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    ]);
    res.json({ success: true, data, pagination: pageInfo(page, limit, total) });
}

export async function sellerReviews(req: Request, res: Response) {
    const sellerId = toObjectId(req.params.sellerId as string, "seller id");
    const { page, limit, skip } = paging(req.query, 6);

    const [r] = await reviews()
        .aggregate([
            { $match: { sellerId } },
            {
                $facet: {
                    summary: [{ $group: { _id: null, count: { $sum: 1 }, average: { $avg: "$rating" } } }],
                    distribution: [{ $group: { _id: "$rating", count: { $sum: 1 } } }, { $sort: { _id: -1 } }],
                    data: [
                        { $sort: { createdAt: -1 } },
                        { $skip: skip },
                        { $limit: limit },
                        ...withReviewer,
                        { $project: { reviewerId: 0, sellerId: 0 } },
                    ],
                },
            },
        ])
        .toArray();

    const total: number = r.summary[0]?.count ?? 0;
    const average: number = r.summary[0]?.average ?? 0;
    res.json({
        success: true,
        summary: { count: total, average: Math.round(average * 10) / 10 },
        distribution: r.distribution.map((d: Document) => ({ rating: d._id, count: d.count })),
        data: r.data,
        pagination: pageInfo(page, limit, total),
    });
}

export async function publicList(req: Request, res: Response) {
    const limit = Math.min(12, Math.max(1, parseInt(str(req.query.limit)) || 6));
    const data = await reviews()
        .aggregate([
            { $match: { rating: { $gte: 4 } } },
            { $sort: { createdAt: -1 } },
            { $limit: limit },
            ...withReviewer,
            { $project: { reviewerId: 0, sellerId: 0, orderId: 0 } },
        ])
        .toArray();
    res.json({ success: true, data });
}

export async function adminList(req: Request, res: Response) {
    const { page, limit, skip } = paging(req.query);
    const match: Document = {};

    const ratingRaw = str(req.query.rating);
    if (ratingRaw) {
        const rating = Number(ratingRaw);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new AppError(400, "Invalid rating");
        match.rating = rating;
    }
    const search = str(req.query.search);
    if (search) {
        const rx = new RegExp(escapeRegex(search), "i");
        match.$or = [{ comment: rx }, { listingTitle: rx }];
    }

    const [r] = await reviews()
        .aggregate([
            { $match: match },
            { $sort: { createdAt: -1 } },
            {
                $facet: {
                    data: [
                        { $skip: skip },
                        { $limit: limit },
                        ...withReviewer,
                        { $lookup: { from: "users", localField: "sellerId", foreignField: "_id", as: "seller" } },
                        { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
                        { $addFields: { seller: { _id: "$seller._id", name: "$seller.name" } } },
                    ],
                    total: [{ $count: "n" }],
                },
            },
        ])
        .toArray();

    res.json({ success: true, data: r.data, pagination: pageInfo(page, limit, r.total[0]?.n ?? 0) });
}

export async function remove(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "review id");
    const doc = await reviews().findOneAndDelete({ _id });
    if (!doc) throw new AppError(404, "Review not found");

    await createNotification({
        userId: doc.reviewerId,
        type: "review_removed",
        title: "Review removed",
        message: `Your review for "${doc.listingTitle}" was removed by an administrator for violating our guidelines.`,
        link: "/dashboard/user/reviews",
    });
    res.json({ success: true, message: "Review removed" });
}