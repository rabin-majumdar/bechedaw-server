import { Request, Response } from "express";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";

const categories = () => getDB().collection("categories");
const listings = () => getDB().collection("listings");

export async function listActive(_req: Request, res: Response) {
    const data = await categories()
        .aggregate([
            { $match: { isActive: true } },
            {
                $lookup: {
                    from: "listings",
                    let: { id: "$_id" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ["$categoryId", "$$id"] },
                                        { $eq: ["$status", "approved"] },
                                        { $ne: ["$isDeleted", true] },
                                    ],
                                },
                            },
                        },
                        { $count: "n" },
                    ],
                    as: "counts",
                },
            },
            { $addFields: { listingCount: { $ifNull: [{ $arrayElemAt: ["$counts.n", 0] }, 0] } } },
            { $project: { counts: 0 } },
            { $sort: { name: 1 } },
        ])
        .toArray();
    res.json({ success: true, data });
}

export async function adminList(_req: Request, res: Response) {
    const data = await categories()
        .aggregate([
            {
                $lookup: {
                    from: "listings",
                    let: { id: "$_id" },
                    pipeline: [
                        { $match: { $expr: { $eq: ["$categoryId", "$$id"] } } },
                        { $count: "n" },
                    ],
                    as: "counts",
                },
            },
            { $addFields: { listingCount: { $ifNull: [{ $arrayElemAt: ["$counts.n", 0] }, 0] } } },
            { $project: { counts: 0 } },
            { $sort: { createdAt: -1 } },
        ])
        .toArray();
    res.json({ success: true, data });
}

export async function getOne(req: Request, res: Response) {
    const doc = await categories().findOne({
        _id: toObjectId(req.params.id as string),
        isActive: true,
    });
    if (!doc) throw new AppError(404, "Category not found");
    res.json({ success: true, data: doc });
}

export async function create(req: Request, res: Response) {
    const { name, description = "", image = "", isActive = true } = req.body;
    const doc = { name, description, image, isActive, createdAt: new Date() };
    const result = await categories().insertOne(doc);
    res.status(201).json({ success: true, data: { _id: result.insertedId, ...doc } });
}

export async function update(req: Request, res: Response) {
    if (Object.keys(req.body).length === 0) {
        throw new AppError(400, "Nothing to update");
    }
    const doc = await categories().findOneAndUpdate(
        { _id: toObjectId(req.params.id as string) },
        { $set: req.body },
        { returnDocument: "after" }
    );
    if (!doc) throw new AppError(404, "Category not found");
    res.json({ success: true, data: doc });
}

export async function remove(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string);

    const attached = await listings().countDocuments({ categoryId: _id });
    if (attached > 0) {
        throw new AppError(
            409,
            `Cannot delete: ${attached} listing(s) use this category. Deactivate it instead.`
        );
    }

    const result = await categories().deleteOne({ _id });
    if (result.deletedCount === 0) throw new AppError(404, "Category not found");
    res.json({ success: true, message: "Category deleted" });
}