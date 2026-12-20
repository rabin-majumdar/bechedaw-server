import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import { notFound, errorHandler } from "./middlewares/errorHandler.js";
import usersRouter from "./modules/users/users.routes.js";
import categoriesRouter from "./modules/categories/categories.routes.js";
import listingsRouter from "./modules/listings/listings.routes.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(morgan("dev"));

app.use(express.json());

app.get("/api/health", (_req, res) => {
    res.json({ success: true, message: "Bechedaw API is running" });
});

app.use("/api/users", usersRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/listings", listingsRouter);
app.use(notFound);
app.use(errorHandler);

export default app;