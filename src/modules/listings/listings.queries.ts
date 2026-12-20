import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { CONDITIONS } from "./listings.schema.js";

const STATUSES = ["pending", "approved", "rejected", "sold", "active"];
const listings = () => getDB().collection("listings");

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SORTS: Record<string, Record<string, 1 | -1>> = {
    newest: { createdAt: -1, _id: -1 },
    price_asc: { price: 1, _id: 1 },
    price_desc: { price: -1, _id: 1 },
    popular: { views: -1, _id: -1 },
};

export function buildMatch(q: Request["query"]): Document {
    const match: Document = { isDeleted: { $ne: true } };

    const search = str(q.search);
    if (search) {
        const rx = new RegExp(escapeRegex(search), "i");
        match.$or = [{ title: rx }, { description: rx }];
    }

    const category = str(q.category);
    if (category) {
        if (!ObjectId.isValid(category)) throw new AppError(400, "Invalid category");
        match.categoryId = new ObjectId(category);
    }

    const price: Document = {};
    const min = str(q.minPrice);
    const max = str(q.maxPrice);
    if (min !== "" && !Number.isNaN(Number(min))) price.$gte = Number(min);
    if (max !== "" && !Number.isNaN(Number(max))) price.$lte = Number(max);
    if (Object.keys(price).length) match.price = price;

    const condition = str(q.condition);
    if (condition) {
        if (!(CONDITIONS as readonly string[]).includes(condition)) {
            throw new AppError(400, "Invalid condition");
        }
        match.condition = condition;
    }

    const location = str(q.location);
    if (location) match.location = { $regex: escapeRegex(location), $options: "i" };

    if (str(q.featured) === "true") match.isFeatured = true;
    return match;
}

function applyStatus(match: Document, raw: unknown) {
    const status = str(raw);
    if (!status) return;
    if (!STATUSES.includes(status)) throw new AppError(400, "Invalid status");
    match.status = status;
}

const refs = (admin: boolean): Document[] => [
    { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "category" } },
    { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
    { $lookup: { from: "users", localField: "sellerId", foreignField: "_id", as: "seller" } },
    { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
    {
        $addFields: {
            category: { _id: "$category._id", name: "$category.name" },
            seller: {
                _id: "$seller._id",
                name: "$seller.name",
                image: "$seller.image",
                businessName: "$seller.businessName",
                ...(admin ? { email: "$seller.email" } : {}),
            },
        },
    },
];

async function queryListings(
    match: Document,
    q: Request["query"],
    opts: { admin?: boolean; truncate?: boolean } = {}
) {
    const page = Math.max(1, parseInt(str(q.page)) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(str(q.limit)) || 12));
    const sort = SORTS[str(q.sort)] ?? SORTS.newest;

    const [result] = await listings()
        .aggregate([
            { $match: match },
            { $sort: sort },
            {
                $facet: {
                    data: [
                        { $skip: (page - 1) * limit },
                        { $limit: limit },
                        ...refs(!!opts.admin),
                        ...(opts.truncate
                            ? [{ $addFields: { description: { $substrCP: ["$description", 0, 140] } } }]
                            : []),
                    ],
                    total: [{ $count: "n" }],
                },
            },
        ])
        .toArray();

    const total: number = result.total[0]?.n ?? 0;
    return {
        data: result.data,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
}

export async function publicList(req: Request, res: Response) {
    const match = { ...buildMatch(req.query), status: "approved" };
    res.json({ success: true, ...(await queryListings(match, req.query, { truncate: true })) });
}

export async function getPublic(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "listing id");

    await listings().updateOne(
        { _id, status: "approved", isDeleted: { $ne: true } },
        { $inc: { views: 1 } }
    );

    const [doc] = await listings()
        .aggregate([
            { $match: { _id, status: { $in: ["approved", "sold"] }, isDeleted: { $ne: true } } },
            ...refs(false),
        ])
        .toArray();

    if (!doc) throw new AppError(404, "Listing not found");
    res.json({ success: true, data: doc });
}

export async function mineList(req: Request, res: Response) {
    const match = { ...buildMatch(req.query), sellerId: new ObjectId(req.user!.id) };
    applyStatus(match, req.query.status);
    res.json({ success: true, ...(await queryListings(match, req.query)) });
}

export async function adminList(req: Request, res: Response) {
    const match = buildMatch(req.query);
    applyStatus(match, req.query.status);
    const seller = str(req.query.seller);
    if (seller) match.sellerId = toObjectId(seller, "seller id");
    res.json({ success: true, ...(await queryListings(match, req.query, { admin: true })) });
}