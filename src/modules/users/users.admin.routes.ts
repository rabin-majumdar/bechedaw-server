import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { banSchema, sellerStatusSchema } from "./users.schema.js";
import * as a from "./users.admin.controller.js";

const router = Router();
router.use(verifyJwt, requireRole("admin"));

router.get("/", asyncHandler(a.list));
router.get("/:id", asyncHandler(a.getOne));
router.patch("/:id/ban", validate(banSchema), asyncHandler(a.setBan));
router.patch("/:id/promote", asyncHandler(a.promote));
router.patch("/:id/seller-status", validate(sellerStatusSchema), asyncHandler(a.setSellerStatus));

export default router;