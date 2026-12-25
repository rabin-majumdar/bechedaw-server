import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole, requireApprovedSeller } from "../../middlewares/requireRole.js";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { checkoutSchema, reasonSchema } from "./orders.schema.js";
import * as c from "./orders.controller.js";

const router = Router();
router.use(verifyJwt);

router.post("/checkout", validate(checkoutSchema), asyncHandler(c.checkout));
router.get("/mine", asyncHandler(c.listMine));
router.get("/sales", requireApprovedSeller, asyncHandler(c.listSales));
router.get("/admin/all", requireRole("admin"), asyncHandler(c.adminList));
router.get("/:id", asyncHandler(c.getOne));

router.post("/:id/pay", asyncHandler(c.pay));
router.patch("/:id/cancel", asyncHandler(c.cancel));
router.patch("/:id/ship", requireApprovedSeller, asyncHandler(c.ship));
router.patch("/:id/deliver", asyncHandler(c.deliver));
router.post("/:id/refund-request", validate(reasonSchema), asyncHandler(c.requestRefund));
router.post("/:id/refund", requireRole("admin"), validate(reasonSchema), asyncHandler(c.refund));
router.post("/:id/refund-reject", requireRole("admin"), validate(reasonSchema), asyncHandler(c.rejectRefund));

export default router;