import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import type Stripe from "stripe";
import { env } from "../../config/env.js";
import { getDB } from "../../config/db.js";
import { getStripe } from "../../config/stripe.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { escapeRegex, paging, str } from "../../utils/query.js";
import { finalizePayment } from "../orders/orders.service.js";

const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];

export async function callback(req: Request, res: Response) {
    const sessionId = str(req.query.session_id);
    const fail = (reason: string) => res.redirect(`${env.clientUrl}/payment/cancelled?reason=${reason}`);
    if (!sessionId.startsWith("cs_")) return fail("invalid");

    try {
        const session = await getStripe().checkout.sessions.retrieve(sessionId);
        const { order } = await finalizePayment(session);
        return res.redirect(`${env.clientUrl}/payment/success?order=${order._id}`);
    } catch (err) {
        console.error("Payment callback failed:", err);
        return fail(err instanceof AppError && err.status === 409 ? "unavailable" : "failed");
    }
}

export async function webhook(req: Request, res: Response) {
    const signature = req.headers["stripe-signature"];
    if (!env.stripeWebhookSecret || typeof signature !== "string") {
        return res.status(400).send("Webhook not configured");
    }

    let event: Stripe.Event;
    try {
        event = getStripe().webhooks.constructEvent(req.body, signature, env.stripeWebhookSecret);
    } catch {
        return res.status(400).send("Invalid signature");
    }

    if (event.type === "checkout.session.completed") {
        try {
            await finalizePayment(event.data.object as Stripe.Checkout.Session);
        } catch (err) {
            if (!(err instanceof AppError) || err.status >= 500) return res.status(500).send("Processing error");
            console.error("Webhook rejected:", err.message);
        }
    }
    res.json({ received: true });
}

export async function list(req: Request, res: Response) {
    const user = req.user!;
    const isAdmin = user.role === "admin";
    const { page, limit, skip } = paging(req.query);

    const match: Document = {};
    const status = str(req.query.status);
    if (status) {
        if (!PAYMENT_STATUSES.includes(status)) throw new AppError(400, "Invalid status");
        match.status = status;

        const search = str(req.query.search);
        if (search) {
            const or: Document[] = [{ transactionId: { $regex: escapeRegex(search), $options: "i" } }];
            if (ObjectId.isValid(search)) or.push({ orderId: new ObjectId(search) });
            match.$or = or;
        }
    }
    if (!isAdmin) {
        if (str(req.query.as) === "seller") {
            if (user.role !== "seller" || user.sellerStatus !== "approved") {
                throw new AppError(403, "Seller access only");
            }
            match.sellerId = new ObjectId(user.id);
        } else {
            match.buyerId = new ObjectId(user.id);
        }
    }

    const [result] = await getDB()
        .collection("payments")
        .aggregate([
            { $match: match },
            { $sort: { createdAt: -1 } },
            {
                $facet: {
                    data: [
                        { $skip: skip },
                        { $limit: limit },
                        { $lookup: { from: "users", localField: "buyerId", foreignField: "_id", as: "buyer" } },
                        { $unwind: { path: "$buyer", preserveNullAndEmptyArrays: true } },
                        { $lookup: { from: "users", localField: "sellerId", foreignField: "_id", as: "seller" } },
                        { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
                        {
                            $addFields: {
                                buyer: { _id: "$buyer._id", name: "$buyer.name", email: "$buyer.email" },
                                seller: { _id: "$seller._id", name: "$seller.name", email: "$seller.email" },
                            },
                        },
                        ...(isAdmin ? [] : [{ $project: { gatewayResponse: 0 } }]),
                    ],
                    total: [{ $count: "n" }],
                },
            },
        ])
        .toArray();

    const total: number = result.total[0]?.n ?? 0;
    res.json({
        success: true,
        data: result.data,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
}

export async function summary(_req: Request, res: Response) {
    const rows = await getDB()
        .collection("payments")
        .aggregate([{ $group: { _id: "$status", count: { $sum: 1 }, total: { $sum: "$amount" } } }])
        .toArray();
    const by = Object.fromEntries(rows.map((r) => [String(r._id), { count: r.count as number, total: r.total as number }]));
    const zero = { count: 0, total: 0 };
    res.json({
        success: true,
        data: { paid: by.paid ?? zero, refunded: by.refunded ?? zero, failed: by.failed ?? zero, pending: by.pending ?? zero },
    });
}