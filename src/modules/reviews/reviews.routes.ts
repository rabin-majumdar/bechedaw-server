import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { createReviewSchema } from "./reviews.schema.js";
import * as c from "./reviews.controller.js";

const router = Router();

router.get("/public", asyncHandler(c.publicList));
router.get("/seller/:sellerId", asyncHandler(c.sellerReviews));

router.get("/mine", verifyJwt, asyncHandler(c.mine));
router.post("/", verifyJwt, validate(createReviewSchema), asyncHandler(c.create));

router.get("/admin/all", verifyJwt, requireRole("admin"), asyncHandler(c.adminList));
router.delete("/:id", verifyJwt, requireRole("admin"), asyncHandler(c.remove));

export default router;