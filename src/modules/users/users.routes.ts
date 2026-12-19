import { Router } from "express";
import { verifyJwt } from "../../middlewares/verifyJwt.js";
import { requireRole, requireApprovedSeller } from "../../middlewares/requireRole.js";

const router = Router();

router.get("/me", verifyJwt, (req, res) => {
    res.json({ success: true, data: req.user });
});

router.get("/_admin-check", verifyJwt, requireRole("admin"), (_req, res) => {
    res.json({ success: true, message: "Admin access OK" });
});
router.get("/_seller-check", verifyJwt, requireApprovedSeller, (_req, res) => {
    res.json({ success: true, message: "Approved seller access OK" });
});

export default router;