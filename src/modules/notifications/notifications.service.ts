import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

export async function createNotification(n: {
    userId: ObjectId;
    type: string;
    title: string;
    message: string;
    link?: string;
}) {
    await getDB().collection("notifications").insertOne({
        ...n,
        isRead: false,
        createdAt: new Date(),
    });
}