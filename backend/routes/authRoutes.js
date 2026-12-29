
const express = require("express");
const router = express.Router();

const authController = require("../controllers/authController");
const authenticate = require("../middleware/authenticate");

// Registration and login
router.post("/register", authController.register);
router.post("/login", authController.login);

// Restaurant membership selection
router.post(
  "/select-membership",
  authenticate,
  authController.selectMembership
);
// Active branch selection
router.post(
  "/select-branch",
  authenticate,
  authController.selectBranch
);
// Authenticated user
router.get("/me", authenticate, authController.me);

// Logout
router.post("/logout", authController.logout);

// Password reset
router.post("/check-reset-email", authController.checkResetEmail);
router.post("/verify-reset-otp", authController.verifyResetOTP);
router.post("/reset-password", authController.resetPassword);

module.exports = router;
