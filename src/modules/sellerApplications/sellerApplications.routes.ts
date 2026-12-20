import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { applySchema, reviewSchema } from "./sellerApplications.schema.js";
import * as c from "./sellerApplications.controller.js";

const router = Router();

router.post("/", verifyJwt, validate(applySchema), asyncHandler(c.apply));
router.get("/me", verifyJwt, asyncHandler(c.getMine));
router.get("/", verifyJwt, requireRole("admin"), asyncHandler(c.adminList));
router.patch(
    "/:id/review",
    verifyJwt,
    requireRole("admin"),
    validate(reviewSchema),
    asyncHandler(c.review)
);

export default router;