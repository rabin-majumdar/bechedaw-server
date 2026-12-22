import { getDB } from "./db.js";

export async function ensureIndexes() {
    const db = getDB();

    await db
        .collection("categories")
        .createIndex({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

    await db.collection("listings").createIndexes([
        { key: { status: 1, createdAt: -1 } },
        { key: { categoryId: 1 } },
        { key: { sellerId: 1 } },
        { key: { price: 1 } },
        { key: { views: -1 } },
    ]);

    await db.collection("notifications").createIndex({ userId: 1, createdAt: -1 });
    await db.collection("sellerApplications").createIndexes([
        {
            key: { userId: 1 },
            unique: true,
            partialFilterExpression: { status: "pending" },
            name: "one_pending_application_per_user",
        },
        { key: { status: 1, createdAt: -1 } },
    ]);
    await db.collection("users").createIndex({ role: 1, sellerStatus: 1 });

    await db.collection("orders").createIndexes([
        { key: { buyerId: 1, createdAt: -1 } },
        { key: { sellerId: 1, createdAt: -1 } },
        { key: { listingId: 1, status: 1 } },
        { key: { stripeSessionId: 1 }, sparse: true },
        { key: { status: 1, paymentStatus: 1, createdAt: -1 } },
    ]);
    await db.collection("payments").createIndexes([
        { key: { transactionId: 1 }, unique: true },
        {
            key: { orderId: 1 },
            unique: true,
            partialFilterExpression: { status: "paid" },
            name: "one_paid_payment_per_order",
        },
        { key: { buyerId: 1, createdAt: -1 } },
        { key: { sellerId: 1, createdAt: -1 } },
    ]);

    await db.collection("reviews").createIndexes([
        { key: { orderId: 1 }, unique: true },
        { key: { sellerId: 1, createdAt: -1 } },
        { key: { reviewerId: 1, createdAt: -1 } },
        { key: { rating: 1, createdAt: -1 } },
    ]);

    console.log("Indexes ensured");
}