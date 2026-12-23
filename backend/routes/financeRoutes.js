
const express = require("express");
const router = express.Router();

const authenticate = require("../middleware/authenticate");
const branchAccess = require("../middleware/branchAccess");
const authorizePermission = require("../middleware/authorizePermission");

const {
  getOverview,
  getBankAccounts,
  createBankAccount,
  addIncome,
  addExpense,
  addFunds,
  transferFunds,
  getTransactions,
  getInvoiceTransactions
} = require("../controllers/financeController");

// All Finance routes require authentication.
router.use(authenticate);

// Verify restaurant membership and branch access.
router.use("/branches/:branchId", branchAccess);

// Finance dashboard overview.
router.get(
  "/branches/:branchId/overview",
  authorizePermission("finance.view_overview"),
  getOverview
);

// Bank and cash accounts.
router.get(
  "/branches/:branchId/bank-accounts",
  authorizePermission("finance.view_accounts"),
  getBankAccounts
);

router.post(
  "/branches/:branchId/bank-accounts",
  authorizePermission("finance.manage_accounts"),
  createBankAccount
);

// Income.
router.post(
  "/branches/:branchId/income",
  authorizePermission("finance.add_income"),
  addIncome
);

// Expenses.
router.post(
  "/branches/:branchId/expenses",
  authorizePermission("finance.add_expense"),
  addExpense
);

// Add funds.
router.post(
  "/branches/:branchId/funds",
  authorizePermission("finance.manage_funds"),
  addFunds
);

// Transfer between accounts.
router.post(
  "/branches/:branchId/transfers",
  authorizePermission("finance.manage_funds"),
  transferFunds
);

// Journal transactions.
router.get(
  "/branches/:branchId/transactions",
  authorizePermission("finance.view_transactions"),
  getTransactions
);

// Sales, purchases, expenses and other income.
router.get(
  "/branches/:branchId/invoice-transactions",
  authorizePermission("finance.view_invoices"),
  getInvoiceTransactions
);

module.exports = router;
