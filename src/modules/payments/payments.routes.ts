import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import * as c from "./payments.controller.js";

const router = Router();

router.get("/callback", asyncHandler(c.callback));
router.get("/", verifyJwt, asyncHandler(c.list));

export default router;