import { ObjectId, Document, WithId } from "mongodb";
import type Stripe from "stripe";
import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { getDB } from "../../config/db.js";
import { getStripe, toStripeAmount } from "../../config/stripe.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { createNotification } from "../notifications/notifications.service.js";

const orders = () => getDB().collection("orders");
const payments = () => getDB().collection("payments");
const listings = () => getDB().collection("listings");

export async function createCheckoutSession(order: WithId<Document>) {
    const image: string | undefined = order.listingSnapshot?.image;
    const session = await getStripe().checkout.sessions.create({
        mode: "payment",
        line_items: [
            {
                quantity: 1,
                price_data: {
                    currency: env.stripeCurrency,
                    unit_amount: toStripeAmount(order.amount),
                    product_data: {
                        name: order.listingSnapshot.title,
                        ...(image?.startsWith("https://") ? { images: [image] } : {}),
                    },
                },
            },
        ],
        client_reference_id: String(order._id),
        metadata: { orderId: String(order._id) },
        success_url: `${env.serverUrl}/api/payments/callback?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${env.clientUrl}/payment/cancelled?order=${order._id}`,
    });

    await orders().updateOne(
        { _id: order._id },
        { $set: { stripeSessionId: session.id, updatedAt: new Date() } }
    );
    return session;
}

export async function expireSession(sessionId?: string) {
    if (!sessionId) return;
    try {
        await getStripe().checkout.sessions.expire(sessionId);
    } catch {
        
    }
}

export async function cancelPendingOrder(order: WithId<Document>) {
    await expireSession(order.stripeSessionId);
    const now = new Date();
    await orders().updateOne(
        { _id: order._id, status: "pending", paymentStatus: { $ne: "paid" } },
        {
            $set: { status: "cancelled", updatedAt: now },
            $push: { timeline: { status: "cancelled", note: "Order cancelled", at: now } } as never,
        }
    );
}

function newTransactionId() {
    return `TXN-${Date.now().toString(36).toUpperCase()}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function finalizePayment(session: Stripe.Checkout.Session) {
    const orderId = session.metadata?.orderId;
    if (!orderId || !ObjectId.isValid(orderId)) throw new AppError(400, "Invalid payment session");

    const order = await orders().findOne({ _id: new ObjectId(orderId) });
    if (!order) throw new AppError(404, "Order not found");
    if (order.paymentStatus === "paid") return { order, alreadyProcessed: true };
    if (order.stripeSessionId !== session.id) {
        throw new AppError(400, "Payment session does not match this order");
    }

    if (session.payment_status !== "paid") throw new AppError(402, "Payment has not been completed");
    if (session.amount_total !== toStripeAmount(order.amount) || session.currency !== env.stripeCurrency) {
        throw new AppError(400, "Payment amount mismatch");
    }

    const now = new Date();
    const paymentIntent =
        typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;

    const claimed = await orders().findOneAndUpdate(
        { _id: order._id, status: "pending", paymentStatus: { $ne: "paid" } },
        {
            $set: { paymentStatus: "paid", status: "confirmed", paidAt: now, updatedAt: now },
            $push: { timeline: { status: "confirmed", note: "Payment received", at: now } } as never,
        },
        { returnDocument: "after" }
    );
    if (!claimed) {
        return { order: (await orders().findOne({ _id: order._id }))!, alreadyProcessed: true };
    }

    const paymentDoc = {
        orderId: order._id,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        listingTitle: order.listingSnapshot.title,
        transactionId: newTransactionId(),
        amount: order.amount,
        method: "stripe",
        gatewayResponse: {
            sessionId: session.id,
            paymentIntent,
            currency: session.currency,
            amountTotal: session.amount_total,
        },
        createdAt: now,
    };

    const sold = await listings().updateOne(
        { _id: order.listingId, status: "approved", isDeleted: { $ne: true } },
        { $set: { status: "sold", isFeatured: false, updatedAt: now } }
    );
    if (sold.modifiedCount === 0) {
        if (paymentIntent) await getStripe().refunds.create({ payment_intent: paymentIntent });
        await orders().updateOne(
            { _id: order._id },
            {
                $set: { status: "cancelled", paymentStatus: "refunded", updatedAt: now },
                $push: {
                    timeline: { status: "cancelled", note: "Item was no longer available. Payment refunded.", at: now },
                } as never,
            }
        );
        await payments().insertOne({ ...paymentDoc, status: "refunded", refundedAt: now });
        await createNotification({
            userId: order.buyerId,
            type: "payment_refunded",
            title: "Payment refunded",
            message: `"${order.listingSnapshot.title}" was sold to another buyer just before your payment completed. You have been refunded.`,
            link: "/dashboard/user/orders",
        });
        throw new AppError(409, "This item was just sold to another buyer. Your payment has been refunded.");
    }

    await payments().insertOne({ ...paymentDoc, status: "paid" });

    await createNotification({
        userId: order.buyerId,
        type: "payment_success",
        title: "Payment successful",
        message: `Your payment for "${order.listingSnapshot.title}" was received.`,
        link: `/dashboard/user/orders/${order._id}`,
    });
    await createNotification({
        userId: order.sellerId,
        type: "order_placed",
        title: "New order received",
        message: `You have a new paid order for "${order.listingSnapshot.title}". Please ship it soon.`,
        link: "/dashboard/seller/sales",
    });

    return { order: claimed, alreadyProcessed: false };
}