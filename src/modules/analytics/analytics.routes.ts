import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole, requireApprovedSeller } from "../../middlewares/requireRole.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import * as c from "./analytics.controller.js";

const router = Router();

router.get("/user", verifyJwt, requireRole("user", "seller"), asyncHandler(c.user));
router.get("/seller", verifyJwt, requireApprovedSeller, asyncHandler(c.seller));
router.get("/admin", verifyJwt, requireRole("admin"), asyncHandler(c.admin));

export default router;