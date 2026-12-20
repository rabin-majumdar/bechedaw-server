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
    console.log("Indexes ensured");
}