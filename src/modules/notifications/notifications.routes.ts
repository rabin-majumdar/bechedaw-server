import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import * as c from "./notifications.controller.js";

const router = Router();
router.use(verifyJwt);

router.get("/", asyncHandler(c.list));
router.patch("/read-all", asyncHandler(c.markAllRead));
router.patch("/:id/read", asyncHandler(c.markRead));
router.delete("/:id", asyncHandler(c.remove));

export default router;