import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import * as c from "./payments.controller.js";

const router = Router();

router.get("/callback", asyncHandler(c.callback));
router.get("/summary", verifyJwt, requireRole("admin"), asyncHandler(c.summary));
router.get("/", verifyJwt, asyncHandler(c.list));

export default router;