const express = require("express");
const router = express.Router();

const authenticate = require("../middleware/authenticate");
const authorizePermission = require("../middleware/authorizePermission");

const {
  getOverview,
  getSales,
  getExpenses,
  getProfit,
  getBranchDetails,
  getMasterAnalysis,
} = require("../controllers/branchAnalysisController");

router.use(authenticate);

router.get(
  "/overview",
  authorizePermission("branch_analysis.view"),
  getOverview
);

router.get(
  "/sales",
  authorizePermission("branch_analysis.view_sales"),
  getSales
);

router.get(
  "/expenses",
  authorizePermission("branch_analysis.view_expenses"),
  getExpenses
);

router.get(
  "/profit",
  authorizePermission("branch_analysis.view_profit"),
  getProfit
);

router.get(
  "/branches/:branchId",
  authorizePermission("branch_analysis.view_details"),
  getBranchDetails
);

router.get(
  "/master",
  authorizePermission("branch_analysis.view"),
  getMasterAnalysis
);

module.exports = router;