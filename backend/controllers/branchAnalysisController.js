
const { sql, getPool } = require("../config/sqlServer");

// --------------------------------------------------
// VALIDATE DATE
// --------------------------------------------------

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

// --------------------------------------------------
// GET DATE FILTERS
// --------------------------------------------------

function getDateFilters(query) {
  const { from, to } = query;

  if (from && !validDate(from)) {
    throw new Error("Invalid start date. Use YYYY-MM-DD.");
  }

  if (to && !validDate(to)) {
    throw new Error("Invalid end date. Use YYYY-MM-DD.");
  }

  if (from && to && from > to) {
    throw new Error("Start date cannot be after end date.");
  }

  return { from, to };
}

// --------------------------------------------------
// GET AUTHORIZED BRANCHES
// Owner/Admin: All active branches
// Manager: Assigned active branches only
// --------------------------------------------------

async function getAuthorizedBranches(pool, req) {
  const { userId, membershipId, restaurantId } = req.user || {};

  if (!userId || !membershipId || !restaurantId) {
    const error = new Error("Invalid login membership.");
    error.statusCode = 401;
    throw error;
  }

  const membershipResult = await pool.request()
    .input("userId", sql.BigInt, userId)
    .input("membershipId", sql.BigInt, membershipId)
    .input("restaurantId", sql.BigInt, restaurantId)
    .query(`
      SELECT TOP (1)
        id,
        restaurant_id,
        role
      FROM restaurant_memberships
      WHERE id = @membershipId
        AND user_id = @userId
        AND restaurant_id = @restaurantId
        AND LOWER(LTRIM(RTRIM(status))) = 'active'
    `);

  if (!membershipResult.recordset.length) {
    const error = new Error("Active restaurant membership not found.");
    error.statusCode = 403;
    throw error;
  }

  const membership = membershipResult.recordset[0];

  const role = String(membership.role || "")
    .trim()
    .toLowerCase();

  if (!["owner", "admin", "manager"].includes(role)) {
    const error = new Error("You do not have Branch Analysis access.");
    error.statusCode = 403;
    throw error;
  }

  let branchQuery;

  if (role === "manager") {
    branchQuery = await pool.request()
      .input("restaurantId", sql.BigInt, restaurantId)
      .input("membershipId", sql.BigInt, membershipId)
      .query(`
        SELECT
          b.id AS branch_id,
          b.branch_name
        FROM branches b
        INNER JOIN membership_branches mb
          ON mb.branch_id = b.id
          AND mb.restaurant_id = b.restaurant_id
        WHERE b.restaurant_id = @restaurantId
          AND mb.membership_id = @membershipId
          AND b.is_active = 1
        ORDER BY b.branch_name
      `);
  } else {
    branchQuery = await pool.request()
      .input("restaurantId", sql.BigInt, restaurantId)
      .query(`
        SELECT
          id AS branch_id,
          branch_name
        FROM branches
        WHERE restaurant_id = @restaurantId
          AND is_active = 1
        ORDER BY branch_name
      `);
  }

  return {
    restaurantId: Number(restaurantId),
    membershipId: Number(membershipId),
    role,
    branches: branchQuery.recordset
  };
}

// --------------------------------------------------
// BUILD DATE CONDITIONS
// --------------------------------------------------

function addDateConditions(request, column, filters) {
  let condition = "";

  if (filters.from) {
    request.input("fromDate", sql.Date, filters.from);
    condition += ` AND ${column} >= @fromDate`;
  }

  if (filters.to) {
    request.input("toDate", sql.Date, filters.to);
    condition += ` AND ${column} < DATEADD(DAY, 1, @toDate)`;
  }

  return condition;
}

// --------------------------------------------------
// GET OVERVIEW
// GET /api/branch-analysis/overview
// Permission: branch_analysis.view
//
// Returns branch names and order counts.
// Financial figures are loaded through their
// separately permission-controlled endpoints.
// --------------------------------------------------

exports.getOverview = async (req, res) => {
  try {
    const pool = await getPool();
    const access = await getAuthorizedBranches(pool, req);
    const filters = getDateFilters(req.query);

    if (!access.branches.length) {
      return res.json({
        success: true,
        data: {
          totalBranches: 0,
          totalOrders: 0,
          branches: []
        }
      });
    }

    const request = pool.request()
      .input("restaurantId", sql.BigInt, access.restaurantId);

    const dateCondition = addDateConditions(
      request,
      "COALESCE(o.placed_at, o.created_at)",
      filters
    );

    const result = await request.query(`
      SELECT
        b.id AS branch_id,
        b.branch_name,
        COUNT(o.id) AS total_orders
      FROM branches b
      LEFT JOIN orders o
        ON o.branch_id = b.id
        AND o.restaurant_id = b.restaurant_id
        AND o.order_status NOT IN ('DRAFT', 'CANCELLED')
        ${dateCondition}
      WHERE b.restaurant_id = @restaurantId
        AND b.is_active = 1
        AND b.id IN (${access.branches.map(b => Number(b.branch_id)).join(",")})
      GROUP BY b.id, b.branch_name
      ORDER BY b.branch_name
    `);

    const branches = result.recordset.map(branch => ({
      branchId: branch.branch_id,
      branchName: branch.branch_name,
      totalOrders: Number(branch.total_orders || 0)
    }));

    return res.json({
      success: true,
      data: {
        totalBranches: branches.length,
        totalOrders: branches.reduce(
          (sum, branch) => sum + branch.totalOrders,
          0
        ),
        branches
      }
    });

  } catch (error) {
    console.error("Branch Analysis overview error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Unable to load Branch Analysis overview."
    });
  }
};

// --------------------------------------------------
// GET SALES
// GET /api/branch-analysis/sales
// Permission: branch_analysis.view_sales
// --------------------------------------------------

exports.getSales = async (req, res) => {
  try {
    const pool = await getPool();
    const access = await getAuthorizedBranches(pool, req);
    const filters = getDateFilters(req.query);

    if (!access.branches.length) {
      return res.json({ success: true, data: [] });
    }

    const request = pool.request()
      .input("restaurantId", sql.BigInt, access.restaurantId);

    const dateCondition = addDateConditions(
      request,
      "COALESCE(o.placed_at, o.created_at)",
      filters
    );

    const result = await request.query(`
      SELECT
        b.id AS branch_id,
        b.branch_name,
        COUNT(o.id) AS total_orders,
        COALESCE(SUM(o.grand_total), 0) AS total_sales
      FROM branches b
      LEFT JOIN orders o
        ON o.branch_id = b.id
        AND o.restaurant_id = b.restaurant_id
        AND o.order_status NOT IN ('DRAFT', 'CANCELLED')
        ${dateCondition}
      WHERE b.restaurant_id = @restaurantId
        AND b.is_active = 1
        AND b.id IN (${access.branches.map(b => Number(b.branch_id)).join(",")})
      GROUP BY b.id, b.branch_name
      ORDER BY total_sales DESC
    `);

    return res.json({
      success: true,
      data: result.recordset.map(row => ({
        branchId: row.branch_id,
        branchName: row.branch_name,
        totalOrders: Number(row.total_orders || 0),
        totalSales: Number(Number(row.total_sales || 0).toFixed(2))
      }))
    });

  } catch (error) {
    console.error("Branch Analysis sales error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Unable to load branch sales."
    });
  }
};

// --------------------------------------------------
// GET EXPENSES
// GET /api/branch-analysis/expenses
// Permission: branch_analysis.view_expenses
// --------------------------------------------------

exports.getExpenses = async (req, res) => {
  try {
    const pool = await getPool();
    const access = await getAuthorizedBranches(pool, req);
    const filters = getDateFilters(req.query);

    if (!access.branches.length) {
      return res.json({ success: true, data: [] });
    }

    const request = pool.request()
      .input("restaurantId", sql.BigInt, access.restaurantId);

    const dateCondition = addDateConditions(
      request,
      "je.entry_date",
      filters
    );

    const result = await request.query(`
      SELECT
        b.id AS branch_id,
        b.branch_name,
        COALESCE(
          SUM(
            CASE
              WHEN c.account_type = 'EXPENSE'
              THEN jl.debit_amount - jl.credit_amount
              ELSE 0
            END
          ),
          0
        ) AS total_expenses
      FROM branches b
      LEFT JOIN journal_entries je
        ON je.branch_id = b.id
        AND je.restaurant_id = b.restaurant_id
        AND je.status = 'POSTED'
        ${dateCondition}
      LEFT JOIN journal_entry_lines jl
        ON jl.journal_entry_id = je.id
      LEFT JOIN chart_of_accounts c
        ON c.id = jl.account_id
      WHERE b.restaurant_id = @restaurantId
        AND b.is_active = 1
        AND b.id IN (${access.branches.map(b => Number(b.branch_id)).join(",")})
      GROUP BY b.id, b.branch_name
      ORDER BY total_expenses DESC
    `);

    return res.json({
      success: true,
      data: result.recordset.map(row => ({
        branchId: row.branch_id,
        branchName: row.branch_name,
        totalExpenses: Number(Number(row.total_expenses || 0).toFixed(2))
      }))
    });

  } catch (error) {
    console.error("Branch Analysis expenses error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Unable to load branch expenses."
    });
  }
};

// --------------------------------------------------
// GET PROFIT
// GET /api/branch-analysis/profit
// Permission: branch_analysis.view_profit
// --------------------------------------------------

exports.getProfit = async (req, res) => {
  try {
    const pool = await getPool();
    const access = await getAuthorizedBranches(pool, req);
    const filters = getDateFilters(req.query);

    if (!access.branches.length) {
      return res.json({ success: true, data: [] });
    }

    const request = pool.request()
      .input("restaurantId", sql.BigInt, access.restaurantId);

    const dateCondition = addDateConditions(
      request,
      "je.entry_date",
      filters
    );

    const result = await request.query(`
      SELECT
        b.id AS branch_id,
        b.branch_name,

        COALESCE(
          SUM(
            CASE
              WHEN c.account_type = 'INCOME'
              THEN jl.credit_amount - jl.debit_amount
              ELSE 0
            END
          ),
          0
        ) AS total_income,

        COALESCE(
          SUM(
            CASE
              WHEN c.account_type = 'EXPENSE'
              THEN jl.debit_amount - jl.credit_amount
              ELSE 0
            END
          ),
          0
        ) AS total_expenses

      FROM branches b

      LEFT JOIN journal_entries je
        ON je.branch_id = b.id
        AND je.restaurant_id = b.restaurant_id
        AND je.status = 'POSTED'
        ${dateCondition}

      LEFT JOIN journal_entry_lines jl
        ON jl.journal_entry_id = je.id

      LEFT JOIN chart_of_accounts c
        ON c.id = jl.account_id

      WHERE b.restaurant_id = @restaurantId
        AND b.is_active = 1
        AND b.id IN (${access.branches.map(b => Number(b.branch_id)).join(",")})

      GROUP BY b.id, b.branch_name
      ORDER BY b.branch_name
    `);

    return res.json({
      success: true,
      data: result.recordset.map(row => {
        const income = Number(row.total_income || 0);
        const expenses = Number(row.total_expenses || 0);

        return {
          branchId: row.branch_id,
          branchName: row.branch_name,
          totalIncome: Number(income.toFixed(2)),
          totalExpenses: Number(expenses.toFixed(2)),
          netProfit: Number((income - expenses).toFixed(2))
        };
      })
    });

  } catch (error) {
    console.error("Branch Analysis profit error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Unable to load branch profit."
    });
  }
};

// --------------------------------------------------
// GET SINGLE BRANCH DETAILS
// GET /api/branch-analysis/branches/:branchId
// Permission: branch_analysis.view_details
// --------------------------------------------------

exports.getBranchDetails = async (req, res) => {
  try {
    const branchId = Number(req.params.branchId);

    if (!Number.isSafeInteger(branchId) || branchId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid branch ID."
      });
    }

    const pool = await getPool();
    const access = await getAuthorizedBranches(pool, req);

    const authorizedBranch = access.branches.find(
      branch => Number(branch.branch_id) === branchId
    );

    if (!authorizedBranch) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this branch."
      });
    }

    const filters = getDateFilters(req.query);

    const request = pool.request()
      .input("restaurantId", sql.BigInt, access.restaurantId)
      .input("branchId", sql.BigInt, branchId);

    const dateCondition = addDateConditions(
      request,
      "COALESCE(o.placed_at, o.created_at)",
      filters
    );

    const result = await request.query(`
      SELECT
        b.id AS branch_id,
        b.branch_name,
        COUNT(o.id) AS total_orders,
        COALESCE(SUM(o.grand_total), 0) AS total_sales
      FROM branches b
      LEFT JOIN orders o
        ON o.branch_id = b.id
        AND o.restaurant_id = b.restaurant_id
        AND o.order_status NOT IN ('DRAFT', 'CANCELLED')
        ${dateCondition}
      WHERE b.id = @branchId
        AND b.restaurant_id = @restaurantId
        AND b.is_active = 1
      GROUP BY b.id, b.branch_name
    `);

    return res.json({
      success: true,
      data: result.recordset[0] || null
    });

  } catch (error) {
    console.error("Branch Analysis details error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Unable to load branch details."
    });
  }
};


// --------------------------------------------------
// MASTER BRANCH ANALYSIS
// GET /api/branch-analysis/master
// Permission: branch_analysis.view
// --------------------------------------------------

exports.getMasterAnalysis = async (req, res) => {
  try {
    const pool = await getPool();
    const access = await getAuthorizedBranches(pool, req);
    const filters = getDateFilters(req.query);

    if (!access.branches.length) {
      return res.json({
        success: true,
        data: {
          branches: [],
          dailySales: [],
          orderStatuses: [],
          orderTypes: [],
          topItems: [],
          purchaseSummary: []
        }
      });
    }

    // Only use branch IDs returned by the authorization query.
    const branchIds = access.branches
      .map(branch => Number(branch.branch_id))
      .filter(id => Number.isSafeInteger(id) && id > 0);

    if (!branchIds.length) {
      return res.json({
        success: true,
        data: {
          branches: [],
          dailySales: [],
          orderStatuses: [],
          orderTypes: [],
          topItems: [],
          purchaseSummary: []
        }
      });
    }

    const branchList = branchIds.join(",");

    // --------------------------------------------------
    // SALES, DAILY TRENDS, ORDER STATUS, ORDER TYPE,
    // TOP-SELLING ITEMS
    // --------------------------------------------------

    const salesRequest = pool.request()
      .input("restaurantId", sql.BigInt, access.restaurantId);

    const salesDate = addDateConditions(
      salesRequest,
      "COALESCE(o.placed_at, o.created_at)",
      filters
    );

    const salesResult = await salesRequest.query(`
      -- 1. Branch-wise sales comparison
      SELECT
        b.id AS branch_id,
        b.branch_name,
        COUNT(o.id) AS total_orders,
        COALESCE(SUM(o.grand_total), 0) AS total_sales,
        COALESCE(
          AVG(CAST(o.grand_total AS decimal(18,2))),
          0
        ) AS average_order_value
      FROM branches b
      LEFT JOIN orders o
        ON o.branch_id = b.id
        AND o.restaurant_id = b.restaurant_id
        AND UPPER(o.order_status) NOT IN ('DRAFT', 'CANCELLED')
        ${salesDate}
      WHERE b.restaurant_id = @restaurantId
        AND b.is_active = 1
        AND b.id IN (${branchList})
      GROUP BY b.id, b.branch_name
      ORDER BY total_sales DESC;

      -- 2. Daily sales trends
      SELECT
        CONVERT(
          date,
          COALESCE(o.placed_at, o.created_at)
        ) AS sales_date,
        o.branch_id,
        b.branch_name,
        COUNT(o.id) AS total_orders,
        COALESCE(SUM(o.grand_total), 0) AS total_sales
      FROM orders o
      INNER JOIN branches b
        ON b.id = o.branch_id
        AND b.restaurant_id = o.restaurant_id
      WHERE o.restaurant_id = @restaurantId
        AND o.branch_id IN (${branchList})
        AND b.is_active = 1
        AND UPPER(o.order_status) NOT IN ('DRAFT', 'CANCELLED')
        ${salesDate}
      GROUP BY
        CONVERT(date, COALESCE(o.placed_at, o.created_at)),
        o.branch_id,
        b.branch_name
      ORDER BY sales_date;

      -- 3. Order status breakdown
      SELECT
        o.branch_id,
        b.branch_name,
        UPPER(o.order_status) AS order_status,
        COUNT(*) AS order_count
      FROM orders o
      INNER JOIN branches b
        ON b.id = o.branch_id
        AND b.restaurant_id = o.restaurant_id
      WHERE o.restaurant_id = @restaurantId
        AND o.branch_id IN (${branchList})
        ${salesDate}
      GROUP BY
        o.branch_id,
        b.branch_name,
        UPPER(o.order_status)
      ORDER BY b.branch_name, order_count DESC;

      -- 4. Order type breakdown
      SELECT
        o.branch_id,
        b.branch_name,
        o.order_type,
        COUNT(*) AS order_count,
        COALESCE(SUM(o.grand_total), 0) AS total_sales
      FROM orders o
      INNER JOIN branches b
        ON b.id = o.branch_id
        AND b.restaurant_id = o.restaurant_id
      WHERE o.restaurant_id = @restaurantId
        AND o.branch_id IN (${branchList})
        AND UPPER(o.order_status) NOT IN ('DRAFT', 'CANCELLED')
        ${salesDate}
      GROUP BY
        o.branch_id,
        b.branch_name,
        o.order_type
      ORDER BY b.branch_name, total_sales DESC;

      -- 5. Menu item performance
      SELECT
        oi.branch_id,
        b.branch_name,
        oi.menu_item_id,
        oi.item_name,
        COALESCE(
          mc.category_name,
          'Uncategorised'
        ) AS category_name,
        SUM(oi.quantity) AS quantity_sold,
        SUM(oi.line_total) AS item_revenue
      FROM order_items oi
      INNER JOIN orders o
        ON o.id = oi.order_id
        AND o.restaurant_id = oi.restaurant_id
        AND o.branch_id = oi.branch_id
      INNER JOIN branches b
        ON b.id = oi.branch_id
        AND b.restaurant_id = oi.restaurant_id
      LEFT JOIN menu_items mi
        ON mi.id = oi.menu_item_id
        AND mi.restaurant_id = oi.restaurant_id
      LEFT JOIN menu_categories mc
        ON mc.id = mi.category_id
        AND mc.restaurant_id = mi.restaurant_id
      WHERE oi.restaurant_id = @restaurantId
        AND oi.branch_id IN (${branchList})
        AND UPPER(o.order_status) NOT IN ('DRAFT', 'CANCELLED')
        ${salesDate}
      GROUP BY
        oi.branch_id,
        b.branch_name,
        oi.menu_item_id,
        oi.item_name,
        mc.category_name
      ORDER BY item_revenue DESC;
    `);

    // --------------------------------------------------
    // PURCHASE AND PAYABLE ANALYSIS
    // --------------------------------------------------

    const purchaseRequest = pool.request()
      .input("restaurantId", sql.BigInt, access.restaurantId);

    const purchaseDate = addDateConditions(
      purchaseRequest,
      "p.purchase_date",
      filters
    );

    const purchaseResult = await purchaseRequest.query(`
      SELECT
        b.id AS branch_id,
        b.branch_name,

        COUNT(p.id) AS purchase_count,

        COALESCE(
          SUM(
            CASE
              WHEN UPPER(p.status) = 'RECEIVED'
              THEN p.grand_total
              ELSE 0
            END
          ),
          0
        ) AS received_purchase_total,

        COALESCE(
          SUM(
            CASE
              WHEN UPPER(p.status) <> 'RECEIVED'
              THEN p.grand_total
              ELSE 0
            END
          ),
          0
        ) AS not_received_purchase_total,

        COALESCE(SUM(p.amount_paid), 0) AS amount_paid,

        COALESCE(SUM(p.balance_due), 0) AS balance_due

      FROM branches b

      LEFT JOIN purchases p
        ON p.branch_id = b.id
        AND p.restaurant_id = b.restaurant_id
        ${purchaseDate}

      WHERE b.restaurant_id = @restaurantId
        AND b.is_active = 1
        AND b.id IN (${branchList})

      GROUP BY b.id, b.branch_name
      ORDER BY b.branch_name;
    `);

    // --------------------------------------------------
    // FORMAT RESPONSE
    // --------------------------------------------------

    const sets = salesResult.recordsets || [];

    const money = value =>
      Number(Number(value || 0).toFixed(2));

    return res.json({
      success: true,

      data: {
        // Branch comparison
        branches: (sets[0] || []).map(row => ({
          branchId: row.branch_id,
          branchName: row.branch_name,
          totalOrders: Number(row.total_orders || 0),
          totalSales: money(row.total_sales),
          averageOrderValue: money(row.average_order_value)
        })),

        // Daily sales
        dailySales: (sets[1] || []).map(row => ({
          date: row.sales_date,
          branchId: row.branch_id,
          branchName: row.branch_name,
          totalOrders: Number(row.total_orders || 0),
          totalSales: money(row.total_sales)
        })),

        // Order status
        orderStatuses: (sets[2] || []).map(row => ({
          branchId: row.branch_id,
          branchName: row.branch_name,
          status: row.order_status,
          count: Number(row.order_count || 0)
        })),

        // Order type
        orderTypes: (sets[3] || []).map(row => ({
          branchId: row.branch_id,
          branchName: row.branch_name,
          orderType: row.order_type,
          count: Number(row.order_count || 0),
          totalSales: money(row.total_sales)
        })),

        // Item performance
        topItems: (sets[4] || []).map(row => ({
          branchId: row.branch_id,
          branchName: row.branch_name,
          menuItemId: row.menu_item_id,
          itemName: row.item_name,
          categoryName: row.category_name,
          quantitySold: Number(row.quantity_sold || 0),
          itemRevenue: money(row.item_revenue)
        })),

        // Purchase and payable analysis
        purchaseSummary: (purchaseResult.recordset || []).map(row => ({
          branchId: row.branch_id,
          branchName: row.branch_name,
          purchaseCount: Number(row.purchase_count || 0),
          receivedPurchaseTotal: money(row.received_purchase_total),
          notReceivedPurchaseTotal: money(row.not_received_purchase_total),
          amountPaid: money(row.amount_paid),
          balanceDue: money(row.balance_due)
        }))
      }
    });

  } catch (error) {
    console.error("Branch Analysis master error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message:
        error.message || "Unable to load Master Branch Analysis."
    });
  }
};
