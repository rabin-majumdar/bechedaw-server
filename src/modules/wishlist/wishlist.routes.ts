import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import * as c from "./wishlist.controller.js";

const router = Router();
router.use(verifyJwt, requireRole("user", "seller"));

router.get("/ids", asyncHandler(c.ids));
router.get("/", asyncHandler(c.list));
router.post("/:listingId", asyncHandler(c.add));
router.delete("/:listingId", asyncHandler(c.remove));

export default router;