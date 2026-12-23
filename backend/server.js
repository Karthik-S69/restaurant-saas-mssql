
require("dotenv").config();

const express = require("express");
const path = require("path");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const { getPool } = require("./config/sqlServer");

const {
  razorpayWebhook
} = require("./controllers/posPaymentController");

// Import API routes
const authRoutes = require("./routes/authRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");
const restaurantRoutes = require("./routes/restaurantRoutes");
const branchRoutes = require("./routes/branchRoutes");
const branchSettingsRoutes = require("./routes/branchSettingsRoutes");
const menuRoutes = require("./routes/menuRoutes");
const posRoutes = require("./routes/posRoutes");
const ordersRoutes = require("./routes/ordersRoutes");
const platformRoutes = require("./routes/platformRoutes");
const tablesRoutes = require("./routes/tablesRoutes");
const inventoryRoutes = require("./routes/inventoryRoutes");
const supplierRoutes = require("./routes/supplierRoutes");
const customerRoutes = require("./routes/customerRoutes");
const purchaseRoutes = require("./routes/purchaseRoutes");
const staffRoutes = require("./routes/staffRoutes");
const reportsRoutes = require("./routes/reportsRoutes");
const recipeRoutes = require("./routes/recipeRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const financeRoutes = require("./routes/financeRoutes");
const permissionsRoutes = require("./routes/permissionsRoutes");
const branchAnalysisRoutes = require("./routes/branchAnalysisRoutes");
const app = express();

app.disable("x-powered-by");

// Security middleware
app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: "cross-origin"
    }
  })
);

// CORS configuration
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:5173",
    credentials: true
  })
);

// Razorpay webhook - must be before express.json()
app.post(
  "/api/webhooks/razorpay",
  express.raw({ type: "application/json" }),
  razorpayWebhook
);

// Request parsing middleware
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Serve uploaded files
app.use(
  "/uploads",
  express.static(path.join(__dirname, "uploads"))
);

// Backend home route
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Restaurant SaaS Backend is running"
  });
});

// SQL Server database health check
app.get("/api/health", async (req, res) => {
  try {
    const pool = await getPool();

    await pool.request().query("SELECT 1 AS database_status");

    res.json({
      success: true,
      backend: "Connected",
      database: "Connected",
      databaseType: "Microsoft SQL Server"
    });
  } catch (error) {
    console.error("Database error:", error.message);

    res.status(500).json({
      success: false,
      backend: "Connected",
      database: "Disconnected"
    });
  }
});

// Authentication endpoints
app.use("/api/auth", authRoutes);

// Dashboard endpoints
app.use("/api/dashboard", dashboardRoutes);

// Restaurant profile endpoints
app.use("/api/restaurant", restaurantRoutes);

// Branch management endpoints
app.use("/api/branches", branchRoutes);

// Branch settings endpoints
app.use("/api/branch-settings", branchSettingsRoutes);

// Menu management endpoints
app.use("/api/menu", menuRoutes);

// POS endpoints
app.use("/api/pos", posRoutes);

// Order management endpoints
app.use("/api/orders", ordersRoutes);

// Platform endpoints
app.use("/api/platforms", platformRoutes);

// Table management endpoints
app.use("/api/tables", tablesRoutes);

// Inventory endpoints
app.use("/api/inventory", inventoryRoutes);

// Supplier management endpoints
app.use("/api/suppliers", supplierRoutes);

// Customer management endpoints
app.use("/api/customers", customerRoutes);

// Staff management endpoints
app.use("/api/staff", staffRoutes);

// Reports management endpoints
app.use("/api/reports", reportsRoutes);

// Purchase management endpoints
app.use("/api/purchases", purchaseRoutes);

// Recipe management endpoints
app.use("/api/recipes", recipeRoutes);

// Finance & Accounts endpoints
app.use("/api/finance", financeRoutes);

// Branch Analysis endpoints
app.use("/api/branch-analysis", branchAnalysisRoutes);

// Notification endpoints
app.use("/api/notifications", notificationRoutes);

// Permissions & Roles endpoints
app.use("/api/permissions", permissionsRoutes);

// Global error handler
app.use((error, req, res, next) => {
  console.error("Backend error:", error);

  res.status(error.status || 500).json({
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? error.message
        : "Internal server error"
  });
});

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(
    `Restaurant SaaS API running on port ${PORT}`
  );
});
