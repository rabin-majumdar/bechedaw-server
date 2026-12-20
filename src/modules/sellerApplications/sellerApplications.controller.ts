import { Request, Response } from "express";
import { ObjectId, Document } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../middlewares/errorHandler.js";
import { toObjectId } from "../../utils/objectId.js";
import { paging, str } from "../../utils/query.js";
import { createNotification } from "../notifications/notifications.service.js";

const apps = () => getDB().collection("sellerApplications");
const users = () => getDB().collection("users");

export async function apply(req: Request, res: Response) {
    const user = req.user!;
    const canApply =
        user.role === "user" || (user.role === "seller" && user.sellerStatus !== "approved");
    if (!canApply) {
        throw new AppError(
            409,
            user.role === "admin"
                ? "Administrators cannot apply as sellers"
                : "You are already an approved seller"
        );
    }

    const userId = new ObjectId(user.id);
    if (await apps().findOne({ userId, status: "pending" })) {
        throw new AppError(409, "You already have an application under review");
    }

    const { businessName, businessDescription, nidOrDocument } = req.body;
    const doc = {
        userId,
        businessName,
        businessDescription,
        nidOrDocument,
        status: "pending",
        createdAt: new Date(),
    };
    const result = await apps().insertOne(doc);
    res.status(201).json({
        success: true,
        message: "Application submitted. We will review it shortly.",
        data: { _id: result.insertedId, ...doc },
    });
}

export async function getMine(req: Request, res: Response) {
    const doc = await apps()
        .find({ userId: new ObjectId(req.user!.id) })
        .sort({ createdAt: -1 })
        .limit(1)
        .next();
    res.json({ success: true, data: doc });
}

export async function adminList(req: Request, res: Response) {
    const { page, limit, skip } = paging(req.query);
    const match: Document = {};
    const status = str(req.query.status);
    if (status) {
        if (!["pending", "approved", "rejected"].includes(status)) {
            throw new AppError(400, "Invalid status");
        }
        match.status = status;
    }

    const [result] = await apps()
        .aggregate([
            { $match: match },
            { $sort: { createdAt: -1 } },
            {
                $facet: {
                    data: [
                        { $skip: skip },
                        { $limit: limit },
                        { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "applicant" } },
                        { $unwind: { path: "$applicant", preserveNullAndEmptyArrays: true } },
                        {
                            $addFields: {
                                applicant: {
                                    _id: "$applicant._id",
                                    name: "$applicant.name",
                                    email: "$applicant.email",
                                    image: "$applicant.image",
                                    role: "$applicant.role",
                                },
                            },
                        },
                    ],
                    total: [{ $count: "n" }],
                },
            },
        ])
        .toArray();

    const total: number = result.total[0]?.n ?? 0;
    res.json({
        success: true,
        data: result.data,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
}

export async function review(req: Request, res: Response) {
    const _id = toObjectId(req.params.id as string, "application id");
    const { status, reason } = req.body as { status: "approved" | "rejected"; reason?: string };

    const application = await apps().findOne({ _id });
    if (!application) throw new AppError(404, "Application not found");
    if (application.status !== "pending") {
        throw new AppError(409, "This application has already been reviewed");
    }

    const applicant = await users().findOne({ _id: application.userId });
    if (!applicant) throw new AppError(404, "Applicant no longer exists");

    const claimed = await apps().updateOne(
        { _id, status: "pending" },
        {
            $set: {
                status,
                reviewedBy: new ObjectId(req.user!.id),
                reviewedAt: new Date(),
                ...(status === "rejected" ? { rejectionReason: reason ?? "" } : {}),
            },
        }
    );
    if (claimed.modifiedCount === 0) {
        throw new AppError(409, "This application has already been reviewed");
    }

    if (applicant.role !== "admin") {
        if (status === "approved") {
            await users().updateOne(
                { _id: applicant._id },
                {
                    $set: {
                        role: "seller",
                        sellerStatus: "approved",
                        businessName: application.businessName,
                        businessDescription: application.businessDescription,
                        updatedAt: new Date(),
                    },
                }
            );
        } else if (applicant.role === "seller") {
            await users().updateOne(
                { _id: applicant._id },
                { $set: { sellerStatus: "rejected", updatedAt: new Date() } }
            );
        }
    }

    await createNotification({
        userId: applicant._id,
        type: `seller_application_${status}`,
        title: status === "approved" ? "Seller application approved" : "Seller application rejected",
        message:
            status === "approved"
                ? "Congratulations! You can now create listings from your seller dashboard."
                : `Your seller application was rejected.${reason ? ` Reason: ${reason}` : ""}`,
        link: status === "approved" ? "/dashboard/seller" : "/dashboard/user/become-seller",
    });

    res.json({ success: true, message: `Application ${status}` });
}