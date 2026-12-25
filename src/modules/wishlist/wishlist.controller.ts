import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { paging } from "../../utils/query.js";

interface UserDoc {
    _id: ObjectId;
    wishlist?: ObjectId[];
}
const users = () => getDB().collection<UserDoc>("users");
const MAX_ITEMS = 200;

async function savedIds(userId: string): Promise<ObjectId[]> {
    const u = await users().findOne({ _id: new ObjectId(userId) }, { projection: { wishlist: 1 } });
    return u?.wishlist ?? [];
}

export async function ids(req: Request, res: Response) {
    res.json({ success: true, ids: (await savedIds(req.user!.id)).map(String) });
}

export async function list(req: Request, res: Response) {
    const { page, limit, skip } = paging(req.query, 12);
    const saved = await savedIds(req.user!.id);

    const [r] = await getDB()
        .collection("listings")
        .aggregate([
            { $match: { _id: { $in: saved }, status: "approved", isDeleted: { $ne: true } } },
            { $sort: { createdAt: -1 } },
            {
                $facet: {
                    data: [
                        { $skip: skip },
                        { $limit: limit },
                        { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "category" } },
                        { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
                        {
                            $addFields: {
                                category: { _id: "$category._id", name: "$category.name" },
                                description: { $substrCP: ["$description", 0, 140] },
                            },
                        },
                        {
                            $project: {
                                title: 1, description: 1, images: 1, price: 1, condition: 1,
                                location: 1, status: 1, category: 1, createdAt: 1, views: 1, isFeatured: 1,
                            },
                        },
                    ],
                    total: [{ $count: "n" }],
                },
            },
        ])
        .toArray();

    const total: number = r.total[0]?.n ?? 0;
    res.json({
        success: true,
        data: r.data,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
}

export async function add(req: Request, res: Response) {
    const listingId = toObjectId(req.params.listingId as string, "listing id");
    const listing = await getDB()
        .collection("listings")
        .findOne({ _id: listingId, status: "approved", isDeleted: { $ne: true } }, { projection: { _id: 1 } });
    if (!listing) throw new AppError(404, "Listing not found");

    const saved = await savedIds(req.user!.id);
    if (!saved.some((i) => i.equals(listingId)) && saved.length >= MAX_ITEMS) {
        throw new AppError(409, `Your wishlist is full (max ${MAX_ITEMS} items)`);
    }
    await users().updateOne({ _id: new ObjectId(req.user!.id) }, { $addToSet: { wishlist: listingId } });
    res.json({ success: true, message: "Saved to wishlist" });
}

export async function remove(req: Request, res: Response) {
    const listingId = toObjectId(req.params.listingId as string, "listing id");
    await users().updateOne({ _id: new ObjectId(req.user!.id) }, { $pull: { wishlist: listingId } });
    res.json({ success: true, message: "Removed from wishlist" });
}