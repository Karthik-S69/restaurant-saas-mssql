
const express = require("express");
const router = express.Router();

const authenticate = require("../middleware/authenticate");

const {
  getOrders,
  getOrderDetails,
  updateOrderStatus,
  createParcelConversion,
  markParcelPacked,
  handOverParcel,
} = require("../controllers/ordersController");

// All order routes require authentication.
router.use(authenticate);

// Existing order routes.
router.get("/", getOrders);
router.get("/:id", getOrderDetails);
router.patch("/:id/status", updateOrderStatus);

// Parcel workflow.
router.post("/:id/parcel", createParcelConversion);
router.patch("/:id/parcel/packed", markParcelPacked);
router.patch("/:id/parcel/hand-over", handOverParcel);

module.exports = router;
