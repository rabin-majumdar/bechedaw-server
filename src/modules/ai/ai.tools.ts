import { Document } from "mongodb";
import { getDB } from "../../config/db.js";
import { escapeRegex } from "../../utils/query.js";

const CONDITIONS = ["new", "like-new", "used", "refurbished"];
const SORTS: Record<string, Record<string, 1 | -1>> = {
    newest: { createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    popular: { views: -1 },
};

export interface SafeListing {
    id: string;
    title: string;
    price: number;
    condition: string;
    location: string;
    category: string;
    description: string;
    image: string;
}

const clean = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function num(v: unknown) {
    if (v === undefined || v === null || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export async function searchListings(args: Record<string, unknown>) {
    const db = getDB();
    const base: Document = { status: "approved", isDeleted: { $ne: true } };
    const applied: Record<string, unknown> = {};

    const categoryName = clean(args.category, 50);
    if (categoryName) {
        const categories = db.collection("categories");
        const cat =
            (await categories.findOne({ isActive: true, name: new RegExp(`^${escapeRegex(categoryName)}$`, "i") })) ??
            (await categories.findOne({ isActive: true, name: new RegExp(escapeRegex(categoryName), "i") }));
        if (cat) {
            base.categoryId = cat._id;
            applied.category = cat.name;
        } else {
            applied.categoryNotFound = categoryName;
        }
    }

    const price: Document = {};
    const min = num(args.minPrice);
    const max = num(args.maxPrice);
    if (min !== undefined) price.$gte = min;
    if (max !== undefined) price.$lte = max;
    if (Object.keys(price).length) {
        base.price = price;
        applied.minPrice = min;
        applied.maxPrice = max;
    }

    const condition = clean(args.condition, 20);
    if (CONDITIONS.includes(condition)) {
        base.condition = condition;
        applied.condition = condition;
    }

    const location = clean(args.location, 60);
    if (location) {
        base.location = { $regex: escapeRegex(location), $options: "i" };
        applied.location = location;
    }

    const sortKey = clean(args.sort, 20);
    const sort = SORTS[sortKey] ?? SORTS.newest;
    applied.sort = SORTS[sortKey] ? sortKey : "newest";

    const run = async (match: Document) => {
        const [total, docs] = await Promise.all([
            db.collection("listings").countDocuments(match),
            db
                .collection("listings")
                .aggregate([
                    { $match: match },
                    { $sort: { ...sort, _id: -1 } },
                    { $limit: 5 },
                    { $lookup: { from: "categories", localField: "categoryId", foreignField: "_id", as: "c" } },
                    {
                        $project: {
                            title: 1, price: 1, condition: 1, location: 1, description: 1,
                            image: { $arrayElemAt: ["$images", 0] },
                            category: { $ifNull: [{ $arrayElemAt: ["$c.name", 0] }, ""] },
                        },
                    },
                ])
                .toArray(),
        ]);
        return { total, docs };
    };

    const tokens = clean(args.query, 80).split(" ").filter((t) => t.length >= 2).slice(0, 4);
    const exact: Document = tokens.length
        ? {
            ...base,
            $and: tokens.map((t) => {
                const rx = new RegExp(escapeRegex(t), "i");
                return { $or: [{ title: rx }, { description: rx }] };
            }),
        }
        : base;
    if (tokens.length) applied.query = tokens.join(" ");

    let { total, docs } = await run(exact);
    let note: string | undefined;

    const hasOtherFilters = ["categoryId", "price", "condition", "location"].some((k) => k in base);
    if (total === 0 && tokens.length > 0 && hasOtherFilters) {
        const wider = await run(base);
        if (wider.total > 0) {
            total = wider.total;
            docs = wider.docs;
            note =
                "No listing matched the keywords exactly. These listings match the other filters (category, budget, location, condition) and may still interest the user. Say clearly that there was no exact match.";
        }
    }

    const listings: SafeListing[] = docs.map((d) => ({
        id: String(d._id),
        title: clean(d.title, 100),
        price: d.price,
        condition: d.condition,
        location: clean(d.location, 60),
        category: d.category,
        description: clean(d.description, 120),
        image: d.image ?? "",
    }));

    return { appliedFilters: applied, totalMatches: total, ...(note ? { note } : {}), listings };
}