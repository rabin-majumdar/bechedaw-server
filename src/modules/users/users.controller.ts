import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";

const COMMON = ["name", "image", "phone", "address"];
const SELLER_ONLY = ["businessName", "businessDescription"];

export async function updateMe(req: Request, res: Response) {
    const user = req.user!;
    const allowed = user.role === "seller" ? [...COMMON, ...SELLER_ONLY] : COMMON;

    const $set: Record<string, unknown> = {};
    for (const key of allowed) {
        if (req.body[key] !== undefined) $set[key] = req.body[key];
    }
    if (Object.keys($set).length === 0) throw new AppError(400, "Nothing to update");
    $set.updatedAt = new Date();

    await getDB().collection("users").updateOne({ _id: new ObjectId(user.id) }, { $set });
    res.json({ success: true, message: "Profile updated" });
}