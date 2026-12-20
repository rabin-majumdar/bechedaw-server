import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole, requireApprovedSeller } from "../../middlewares/requireRole.js";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import {
    createListingSchema, updateListingSchema, statusSchema, featureSchema,
} from "./listings.schema.js";
import * as q from "./listings.queries.js";
import * as c from "./listings.controller.js";

const router = Router();
const seller = [verifyJwt, requireApprovedSeller];
const admin = [verifyJwt, requireRole("admin")];

router.get("/", asyncHandler(q.publicList));
router.get("/mine/all", ...seller, asyncHandler(q.mineList));
router.get("/mine/:id", ...seller, asyncHandler(c.getMine));
router.get("/admin/all", ...admin, asyncHandler(q.adminList));
router.get("/:id", asyncHandler(q.getPublic));

router.post("/", ...seller, validate(createListingSchema), asyncHandler(c.create));
router.put("/:id", ...seller, validate(updateListingSchema), asyncHandler(c.update));
router.delete("/:id", verifyJwt, requireRole("seller", "admin"), asyncHandler(c.remove));

router.patch("/:id/status", ...admin, validate(statusSchema), asyncHandler(c.setStatus));
router.patch("/:id/feature", ...admin, validate(featureSchema), asyncHandler(c.setFeatured));

export default router;