import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { validate } from "../../middlewares/validate.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { profileSchema } from "./users.schema.js";
import { updateMe } from "./users.controller.js";

const router = Router();

router.get("/me", verifyJwt, (req, res) => {
    res.json({ success: true, data: req.user });
});
router.patch("/me", verifyJwt, validate(profileSchema), asyncHandler(updateMe));

export default router;