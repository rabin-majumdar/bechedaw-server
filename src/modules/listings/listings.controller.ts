import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { createNotification } from "../notifications/notifications.service.js";

const listings = () => getDB().collection("listings");
const categories = () => getDB().collection("categories");
const orders = () => getDB().collection("orders");

async function findOwned(req: Request) {
    const _id = toObjectId(req.params.id as string, "listing id");
    const doc = await listings().findOne({ _id, isDeleted: { $ne: true } });
    if (!doc) throw new AppError(404, "Listing not found");
    if (String(doc.sellerId) !== req.user!.id) {
        throw new AppError(403, "You can only manage your own listings");
    }
    return doc;
}

export async function getMine(req: Request, res: Response) {
    res.json({ success: true, data: await findOwned(req) });
}

export async function create(req: Request, res: Response) {
    const b = req.body;
    const category = await categories().findOne({
        _id: toObjectId(b.categoryId, "category id"),
        isActive: true,
    });
    if (!category) throw new AppError(400, "Selected category is not available");

    const now = new Date();
    const doc = {
        title: b.title,
        description: b.description,
        images: b.images,
        price: b.price,
        categoryId: category._id,
        condition: b.condition,
        location: b.location,
        sellerId: new ObjectId(req.user!.id),
        status: "pending",
        isFeatured: false,
        views: 0,
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
    };
    const result = await listings().insertOne(doc);
    res.status(201).json({
        success: true,
        message: "Listing submitted for admin approval",
        data: { _id: result.insertedId, ...doc },
    });
}

export async function update(req: Request, res: Response) {
    const listing = await findOwned(req);
    if (listing.status === "sold") throw new AppError(409, "Sold listings cannot be edited");

    const data = { ...req.body };
    if (Object.keys(data).length === 0) throw new AppError(400, "Nothing to update");

    const inProgress = await orders().countDocuments({
        listingId: listing._id,
        status: { $in: ["confirmed", "shipped"] },
    });
    if (inProgress > 0) {
        throw new AppError(409, "This listing has an order in progress and cannot be edited");
    }

    if (data.categoryId) {
        const category = await categories().findOne({
            _id: toObjectId(data.categoryId, "category id"),
            isActive: true,
        });
        if (!category) throw new AppError(400, "Selected category is not available");
        data.categoryId = category._id;
    }

    await listings().updateOne(
        { _id: listing._id },
        {
            $set: { ...data, status: "pending", isFeatured: false, updatedAt: new Date() },
            $unset: { rejectionReason: "" },
        }
    );
    const updated = await listings().findOne({ _id: listing._id });
    res.json({ success: true, message: "Listing updated and sent for admin review", data: updated });
}

export async function remove(req: Request, res: Response) {
    const user = req.user!;
    const _id = toObjectId(req.params.id as string, "listing id");
    const listing = await listings().findOne({ _id, isDeleted: { $ne: true } });
    if (!listing) throw new AppError(404, "Listing not found");

    const isAdmin = user.role === "admin";
    if (!isAdmin && String(listing.sellerId) !== user.id) {
        throw new AppError(403, "You can only delete your own listings");
    }

    const hasOrders = (await orders().countDocuments({ listingId: _id }, { limit: 1 })) > 0;
    if (hasOrders) {
        await listings().updateOne(
            { _id },
            { $set: { isDeleted: true, isFeatured: false, deletedAt: new Date() } }
        );
    } else {
        await listings().deleteOne({ _id });
    }

    if (isAdmin && String(listing.sellerId) !== user.id) {
        await createNotification({
            userId: listing.sellerId,
            type: "listing_removed",
            title: "Listing removed",
            message: `Your listing "${listing.title}" was removed by an administrator.`,
            link: "/dashboard/seller/listings",
        });
    }
    res.json({ success: true, message: "Listing deleted" });
}

export async function setStatus(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "listing id");
    const { status, reason } = req.body as { status: "approved" | "rejected"; reason?: string };

    const listing = await listings().findOne({ _id, isDeleted: { $ne: true } });
    if (!listing) throw new AppError(404, "Listing not found");
    if (listing.status === "sold") throw new AppError(409, "Sold listings cannot be moderated");

    const update =
        status === "approved"
            ? { $set: { status, updatedAt: new Date() }, $unset: { rejectionReason: "" } }
            : {
                $set: {
                    status,
                    isFeatured: false,
                    rejectionReason: reason ?? "",
                    updatedAt: new Date(),
                },
            };
    await listings().updateOne({ _id }, update);

    await createNotification({
        userId: listing.sellerId,
        type: `listing_${status}`,
        title: status === "approved" ? "Listing approved" : "Listing rejected",
        message:
            status === "approved"
                ? `Your listing "${listing.title}" is now live on the marketplace.`
                : `Your listing "${listing.title}" was rejected.${reason ? ` Reason: ${reason}` : ""}`,
        link: "/dashboard/seller/listings",
    });

    res.json({ success: true, message: `Listing ${status}` });
}

export async function setFeatured(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "listing id");
    const { isFeatured } = req.body as { isFeatured: boolean };

    const listing = await listings().findOne({ _id, isDeleted: { $ne: true } });
    if (!listing) throw new AppError(404, "Listing not found");
    if (isFeatured && listing.status !== "approved") {
        throw new AppError(409, "Only approved listings can be featured");
    }

    await listings().updateOne({ _id }, { $set: { isFeatured, updatedAt: new Date() } });
    res.json({ success: true, message: isFeatured ? "Listing featured" : "Listing unfeatured" });
}