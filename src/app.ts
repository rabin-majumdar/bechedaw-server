import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";
import { ensureIndexes } from "./config/indexes.js";
import { notFound, errorHandler } from "./middlewares/errorHandler.js";
import { asyncHandler } from "./middlewares/asyncHandler.js";
import usersRouter from "./modules/users/users.routes.js";
import adminUsersRouter from "./modules/users/users.admin.routes.js";
import categoriesRouter from "./modules/categories/categories.routes.js";
import listingsRouter from "./modules/listings/listings.routes.js";
import sellerApplicationsRouter from "./modules/sellerApplications/sellerApplications.routes.js";
import ordersRouter from "./modules/orders/orders.routes.js";
import paymentsRouter from "./modules/payments/payments.routes.js";
import reviewsRouter from "./modules/reviews/reviews.routes.js";
import notificationsRouter from "./modules/notifications/notifications.routes.js";
import { webhook } from "./modules/payments/payments.controller.js";
import analyticsRouter from "./modules/analytics/analytics.routes.js";
import aiRouter from "./modules/ai/ai.routes.js";
import wishlistRouter from "./modules/wishlist/wishlist.routes.js";

const app = express();
app.set("trust proxy", 1);

app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(morgan("dev"));

let ready: Promise<unknown> | null = null;
function ensureReady() {
    if (!ready) {
        ready = connectDB()
            .then(() => ensureIndexes().catch((e) => console.error("Index error:", e)))
            .catch((err) => {
                ready = null;
                throw err;
            });
    }
    return ready;
}

app.use((_req, _res, next) => {
    ensureReady().then(() => next(), next);
});

app.post("/api/payments/webhook", express.raw({ type: "application/json" }), asyncHandler(webhook));

app.use(express.json());

app.get("/", (_req, res) => {
    res.json({
        success: true,
        name: "Bechedaw.com API",
        message: "Community marketplace for pre-owned goods",
        health: "/api/health",
    });
});

app.get("/api/health", (_req, res) => {
    res.json({ success: true, message: "Bechedaw API is running" });
});

app.use("/api/users", usersRouter);
app.use("/api/admin/users", adminUsersRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/listings", listingsRouter);
app.use("/api/seller-applications", sellerApplicationsRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/reviews", reviewsRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/ai", aiRouter);
app.use("/api/wishlist", wishlistRouter);
app.use("/api/analytics", analyticsRouter);
app.use(notFound);
app.use(errorHandler);

export default app;