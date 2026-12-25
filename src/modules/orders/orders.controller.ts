import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import { getDB } from "../../config/db.js";
import { getStripe } from "../../config/stripe.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { escapeRegex, paging, str } from "../../utils/query.js";
import { createNotification } from "../notifications/notifications.service.js";
import { cancelPendingOrder, createCheckoutSession, expireSession } from "./orders.service.js";

const orders = () => getDB().collection("orders");
const payments = () => getDB().collection("payments");
const listings = () => getDB().collection("listings");
const users = () => getDB().collection("users");

const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"];
const PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"];

async function loadOrder(req: Request) {
    const order = await orders().findOne({ _id: toObjectId(req.params.id as string, "order id") });
    if (!order) throw new AppError(404, "Order not found");
    return order;
}

const isBuyer = (o: Document, req: Request) => String(o.buyerId) === req.user!.id;
const isSeller = (o: Document, req: Request) => String(o.sellerId) === req.user!.id;

async function moveTo(order: Document, from: string, to: string, note: string) {
    const now = new Date();
    const r = await orders().updateOne(
        { _id: order._id, status: from },
        {
            $set: { status: to, updatedAt: now },
            $push: { timeline: { status: to, note, at: now } } as never,
        }
    );
    if (r.modifiedCount === 0) throw new AppError(409, "Order status has already changed");
}

export async function checkout(req: Request, res: Response) {
    const user = req.user!;
    if (user.role === "admin") throw new AppError(403, "Administrators cannot purchase items");

    const { listingId, shippingAddress } = req.body;
    const listing = await listings().findOne({
        _id: toObjectId(listingId, "listing id"),
        status: "approved",
        isDeleted: { $ne: true },
    });
    if (!listing) throw new AppError(404, "This listing is no longer available");
    if (String(listing.sellerId) === user.id) throw new AppError(403, "You cannot buy your own listing");

    const buyerId = new ObjectId(user.id);

    const stale = await orders()
        .find({ buyerId, listingId: listing._id, status: "pending", paymentStatus: { $ne: "paid" } })
        .toArray();
    for (const o of stale) await cancelPendingOrder(o);

    const now = new Date();
    const order = {
        buyerId,
        sellerId: listing.sellerId,
        listingId: listing._id,
        amount: listing.price,
        status: "pending",
        paymentStatus: "unpaid",
        shippingAddress,
        listingSnapshot: { title: listing.title, image: listing.images?.[0] ?? "", price: listing.price },
        timeline: [{ status: "pending", note: "Order placed", at: now }],
        createdAt: now,
        updatedAt: now,
    };
    const result = await orders().insertOne(order);

    try {
        const session = await createCheckoutSession({ _id: result.insertedId, ...order });
        res.status(201).json({ success: true, data: { orderId: result.insertedId, url: session.url } });
    } catch (err) {
        await orders().deleteOne({ _id: result.insertedId });
        throw err;
    }
}

export async function pay(req: Request, res: Response) {
    const order = await loadOrder(req);
    if (!isBuyer(order, req)) throw new AppError(403, "You can only pay for your own orders");
    if (order.status !== "pending" || order.paymentStatus === "paid") {
        throw new AppError(409, "This order is not awaiting payment");
    }
    const listing = await listings().findOne({
        _id: order.listingId,
        status: "approved",
        isDeleted: { $ne: true },
    });
    if (!listing) {
        await cancelPendingOrder(order);
        throw new AppError(409, "This item is no longer available");
    }

    await expireSession(order.stripeSessionId);
    const session = await createCheckoutSession(order);
    res.json({ success: true, data: { orderId: order._id, url: session.url } });
}

export async function cancel(req: Request, res: Response) {
    const order = await loadOrder(req);
    if (!isBuyer(order, req)) throw new AppError(403, "You can only cancel your own orders");
    if (order.status !== "pending" || order.paymentStatus === "paid") {
        throw new AppError(409, "Only unpaid orders can be cancelled");
    }
    await cancelPendingOrder(order);
    res.json({ success: true, message: "Order cancelled" });
}


export async function ship(req: Request, res: Response) {
    const order = await loadOrder(req);
    if (!isSeller(order, req)) throw new AppError(403, "You can only manage your own orders");
    if (order.status !== "confirmed") throw new AppError(409, "Only confirmed orders can be marked as shipped");

    await moveTo(order, "confirmed", "shipped", "Seller shipped the item");
    await createNotification({
        userId: order.buyerId,
        type: "order_shipped",
        title: "Your order has been shipped",
        message: `"${order.listingSnapshot.title}" is on its way.`,
        link: `/dashboard/user/orders/${order._id}`,
    });
    res.json({ success: true, message: "Order marked as shipped" });
}

export async function deliver(req: Request, res: Response) {
    const order = await loadOrder(req);
    if (!isBuyer(order, req) && !isSeller(order, req)) {
        throw new AppError(403, "You can only manage your own orders");
    }
    if (order.status !== "shipped") throw new AppError(409, "Only shipped orders can be marked as delivered");

    const byBuyer = isBuyer(order, req);
    await moveTo(order, "shipped", "delivered", byBuyer ? "Buyer confirmed delivery" : "Seller marked as delivered");
    await createNotification({
        userId: byBuyer ? order.sellerId : order.buyerId,
        type: "order_delivered",
        title: "Order delivered",
        message: `The order for "${order.listingSnapshot.title}" is marked as delivered.`,
        link: byBuyer ? "/dashboard/seller/sales" : `/dashboard/user/orders/${order._id}`,
    });
    res.json({ success: true, message: "Order marked as delivered" });
}


export async function requestRefund(req: Request, res: Response) {
    const order = await loadOrder(req);
    if (!isBuyer(order, req)) throw new AppError(403, "You can only request refunds for your own orders");
    if (order.paymentStatus !== "paid" || !["confirmed", "shipped", "delivered"].includes(order.status)) {
        throw new AppError(409, "This order is not eligible for a refund");
    }
    if (order.refundRequest?.status === "requested") {
        throw new AppError(409, "A refund request is already pending");
    }
    await orders().updateOne(
        { _id: order._id },
        {
            $set: {
                refundRequest: { status: "requested", reason: req.body.reason, at: new Date() },
                updatedAt: new Date(),
            },
        }
    );
    res.json({ success: true, message: "Refund request submitted" });
}

export async function rejectRefund(req: Request, res: Response) {
    const order = await loadOrder(req);
    if (order.refundRequest?.status !== "requested") {
        throw new AppError(409, "There is no pending refund request for this order");
    }
    const now = new Date();
    await orders().updateOne(
        { _id: order._id },
        {
            $set: {
                "refundRequest.status": "rejected",
                "refundRequest.adminNote": req.body.reason,
                "refundRequest.reviewedAt": now,
                updatedAt: now,
            },
        }
    );
    await createNotification({
        userId: order.buyerId,
        type: "refund_rejected",
        title: "Refund request declined",
        message: `Your refund request for "${order.listingSnapshot.title}" was declined. Reason: ${req.body.reason}`,
        link: `/dashboard/user/orders/${order._id}`,
    });
    res.json({ success: true, message: "Refund request declined" });
}

export async function refund(req: Request, res: Response) {
    const order = await loadOrder(req);
    if (order.paymentStatus !== "paid" || !["confirmed", "shipped", "delivered"].includes(order.status)) {
        throw new AppError(409, "This order cannot be refunded");
    }
    const payment = await payments().findOne({ orderId: order._id, status: "paid" });
    const paymentIntent: string | undefined = payment?.gatewayResponse?.paymentIntent;
    if (!payment || !paymentIntent) throw new AppError(409, "No payment record found for this order");

    await getStripe().refunds.create({ payment_intent: paymentIntent });

    const now = new Date();
    await payments().updateOne({ _id: payment._id }, { $set: { status: "refunded", refundedAt: now } });
    await orders().updateOne(
        { _id: order._id },
        {
            $set: {
                status: "refunded",
                paymentStatus: "refunded",
                updatedAt: now,
                ...(order.refundRequest ? { "refundRequest.status": "approved" } : {}),
            },
            $push: {
                timeline: { status: "refunded", note: `Refunded by admin: ${req.body.reason}`, at: now },
            } as never,
        }
    );
    if (order.status !== "delivered") {
        await listings().updateOne({ _id: order.listingId, status: "sold" }, { $set: { status: "approved", updatedAt: now } });
    }

    await createNotification({
        userId: order.buyerId,
        type: "order_refunded",
        title: "Refund issued",
        message: `Your payment for "${order.listingSnapshot.title}" has been refunded.`,
        link: `/dashboard/user/orders/${order._id}`,
    });
    await createNotification({
        userId: order.sellerId,
        type: "order_refunded",
        title: "Order refunded",
        message: `The order for "${order.listingSnapshot.title}" was refunded by an administrator.`,
        link: "/dashboard/seller/sales",
    });
    res.json({ success: true, message: "Order refunded" });
}


const withParties: Document[] = [
    { $lookup: { from: "users", localField: "buyerId", foreignField: "_id", as: "buyer" } },
    { $unwind: { path: "$buyer", preserveNullAndEmptyArrays: true } },
    { $lookup: { from: "users", localField: "sellerId", foreignField: "_id", as: "seller" } },
    { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
    {
        $addFields: {
            buyer: { _id: "$buyer._id", name: "$buyer.name", email: "$buyer.email", image: "$buyer.image" },
            seller: {
                _id: "$seller._id", name: "$seller.name", email: "$seller.email",
                image: "$seller.image", businessName: "$seller.businessName",
            },
        },
    },

    {
        $lookup: {
            from: "reviews",
            localField: "_id",
            foreignField: "orderId",
            pipeline: [{ $project: { rating: 1, comment: 1, createdAt: 1 } }],
            as: "review",
        },
    },
    { $addFields: { review: { $arrayElemAt: ["$review", 0] } } },
];

function filters(q: Request["query"]) {
    const m: Document = {};
    const status = str(q.status);
    if (status) {
        if (!ORDER_STATUSES.includes(status)) throw new AppError(400, "Invalid status");
        m.status = status;
    }
    const paymentStatus = str(q.paymentStatus);
    if (paymentStatus) {
        if (!PAYMENT_STATUSES.includes(paymentStatus)) throw new AppError(400, "Invalid payment status");
        m.paymentStatus = paymentStatus;
    }
    const range: Document = {};
    const from = str(q.from);
    const to = str(q.to);
    if (from && !Number.isNaN(Date.parse(from))) range.$gte = new Date(from);
    if (to && !Number.isNaN(Date.parse(to))) {
        const d = new Date(to);
        d.setUTCHours(23, 59, 59, 999);
        range.$lte = d;
    }
    if (Object.keys(range).length) m.createdAt = range;
    if (str(q.refundRequested) === "true") m["refundRequest.status"] = "requested";
    return m;
}

async function runList(match: Document, q: Request["query"], hideInternal: boolean) {
    const { page, limit, skip } = paging(q);
    const [result] = await orders()
        .aggregate([
            { $match: match },
            { $sort: { createdAt: -1 } },
            {
                $facet: {
                    data: [
                        { $skip: skip },
                        { $limit: limit },
                        ...withParties,
                        ...(hideInternal ? [{ $project: { stripeSessionId: 0 } }] : []),
                    ],
                    total: [{ $count: "n" }],
                },
            },
        ])
        .toArray();
    const total: number = result.total[0]?.n ?? 0;
    return { data: result.data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function listMine(req: Request, res: Response) {
    const match = { ...filters(req.query), buyerId: new ObjectId(req.user!.id) };
    res.json({ success: true, ...(await runList(match, req.query, true)) });
}

export async function listSales(req: Request, res: Response) {
    const match = {
        ...filters(req.query),
        sellerId: new ObjectId(req.user!.id),
        paymentStatus: { $in: ["paid", "refunded"] },
    };
    res.json({ success: true, ...(await runList(match, req.query, true)) });
}

export async function adminList(req: Request, res: Response) {
    const match = filters(req.query);
    const search = str(req.query.search);
    if (search) {
        if (ObjectId.isValid(search)) {
            const id = new ObjectId(search);
            match.$or = [{ _id: id }, { buyerId: id }, { sellerId: id }];
        } else {
            const rx = new RegExp(escapeRegex(search), "i");
            const ids = (
                await users().find({ $or: [{ name: rx }, { email: rx }] }, { projection: { _id: 1 } }).limit(50).toArray()
            ).map((u) => u._id);
            match.$or = [{ buyerId: { $in: ids } }, { sellerId: { $in: ids } }];
        }
    }
    res.json({ success: true, ...(await runList(match, req.query, false)) });
}

export async function getOne(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "order id");
    const [doc] = await orders().aggregate([{ $match: { _id } }, ...withParties]).toArray();
    if (!doc) throw new AppError(404, "Order not found");

    const user = req.user!;
    const isAdmin = user.role === "admin";
    if (!isAdmin && String(doc.buyerId) !== user.id && String(doc.sellerId) !== user.id) {
        throw new AppError(404, "Order not found");
    }

    const payment = await payments().findOne(
        { orderId: _id },
        isAdmin ? {} : { projection: { gatewayResponse: 0 } }
    );
    if (!isAdmin) delete doc.stripeSessionId;
    res.json({ success: true, data: { ...doc, payment } });
}