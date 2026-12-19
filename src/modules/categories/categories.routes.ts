import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { createCategorySchema, updateCategorySchema } from "./categories.schema.js";
import * as c from "./categories.controller.js";

const router = Router();
const admin = [verifyJwt, requireRole("admin")];

router.get("/", asyncHandler(c.listActive));
router.get("/admin/all", ...admin, asyncHandler(c.adminList));
router.get("/:id", asyncHandler(c.getOne));

router.post("/", ...admin, validate(createCategorySchema), asyncHandler(c.create));
router.put("/:id", ...admin, validate(updateCategorySchema), asyncHandler(c.update));
router.delete("/:id", ...admin, asyncHandler(c.remove));

export default router;