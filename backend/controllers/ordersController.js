const { sql, getPool } = require("../config/sqlServer");
const { getRequirements, roundQuantity } = require("../utils/recipeStock");
const { createJournalEntry } = require("../services/accountingService");

// Get the logged-in user's selected active restaurant membership.
// Resolve the authenticated membership AND its selected branch. Never fall
// back to the membership's primary branch or an unfiltered restaurant query.
async function getMembership(userId, membershipId, selectedBranchId) {
  if (!membershipId || !selectedBranchId) return null;

  const branchId = Number(selectedBranchId);
  if (!Number.isSafeInteger(branchId) || branchId <= 0) return null;

  const pool = await getPool();
  const result = await pool.request()
    .input("userId", sql.BigInt, userId)
    .input("membershipId", sql.BigInt, membershipId)
    .query(`
      SELECT TOP (1)
        id AS membership_id,
        restaurant_id,
        branch_id AS primary_branch_id,
        role
      FROM restaurant_memberships
      WHERE id = @membershipId
        AND user_id = @userId
        AND status = 'active'
    `);

  const membership = result.recordset[0];
  if (!membership) return null;

  const branchResult = await pool.request()
    .input("branchId", sql.BigInt, branchId)
    .input("restaurantId", sql.BigInt, membership.restaurant_id)
    .query(`
      SELECT TOP (1) id
      FROM branches
      WHERE id = @branchId
        AND restaurant_id = @restaurantId
        AND is_active = 1
    `);

  if (branchResult.recordset.length === 0) return null;

  const role = String(membership.role || "").toLowerCase();
  if (!["owner", "admin"].includes(role)) {
    const assignment = await pool.request()
      .input("membershipId", sql.BigInt, membership.membership_id)
      .input("branchId", sql.BigInt, branchId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        SELECT TOP (1) 1 AS assigned
        FROM membership_branches
        WHERE membership_id = @membershipId
          AND branch_id = @branchId
          AND restaurant_id = @restaurantId
      `);
    if (assignment.recordset.length === 0) return null;
  }

  // Existing controller queries use membership.branch_id for their branch
  // predicates. Set it to the branch authenticated in the JWT.
  return { ...membership, branch_id: branchId };
}

const allowedRoles = [
  "owner",
  "admin",
  "manager",
  "cashier",
  "captain",
  "kitchen",
];

const validStatuses = [
  "DRAFT",
  "PLACED",
  "PREPARING",
  "READY",
  "SERVED",
  "COMPLETED",
  "CANCELLED",
];

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

// ==========================================
// GET ALL ORDERS
// GET /api/orders
// ==========================================

exports.getOrders = async (req, res) => {
  try {
    const membership = await getMembership(
      req.user.userId,
      req.user.membershipId,
      req.user.branchId,
    );

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "Active restaurant membership not found.",
      });
    }

    const role = String(membership.role || "").toLowerCase();

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to view orders.",
      });
    }

    const { branchId, status, search, from, to } = req.query;

    const conditions = ["o.restaurant_id = @restaurantId"];

    const pool = await getPool();
    const request = pool.request();

    request.input("restaurantId", sql.BigInt, membership.restaurant_id);

    // The JWT is the source of truth. A query parameter may not switch scope.
    if (branchId && String(branchId) !== String(membership.branch_id)) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to the selected branch.",
      });
    }
    conditions.push("o.branch_id = @branchId");
    request.input("branchId", sql.BigInt, membership.branch_id);


    // Status filter.
    if (status) {
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid order status.",
        });
      }

      conditions.push("o.order_status = @status");

      request.input("status", sql.NVarChar(30), status);
    }

    // Search by order number, customer name or phone.
    if (search && String(search).trim()) {
      const searchValue = `%${String(search).trim().slice(0, 100)}%`;

      conditions.push(`
        (
          o.order_number LIKE @search
          OR o.customer_name LIKE @search
          OR o.customer_phone LIKE @search
        )
      `);

      request.input("search", sql.NVarChar(300), searchValue);
    }

    // Start date filter.
    if (from) {
      if (!validDate(from)) {
        return res.status(400).json({
          success: false,
          message: "Invalid start date. Use YYYY-MM-DD.",
        });
      }

      conditions.push("o.created_at >= @fromDate");

      request.input("fromDate", sql.Date, from);
    }

    // End date filter.
    if (to) {
      if (!validDate(to)) {
        return res.status(400).json({
          success: false,
          message: "Invalid end date. Use YYYY-MM-DD.",
        });
      }

      conditions.push("o.created_at < DATEADD(DAY, 1, @toDate)");

      request.input("toDate", sql.Date, to);
    }

    if (from && to && from > to) {
      return res.status(400).json({
        success: false,
        message: "Start date cannot be after end date.",
      });
    }

    const whereClause = conditions.join(" AND ");

    const result = await request.query(`
      SELECT
        o.id,
        o.order_number,
        o.invoice_number,
        o.branch_id,
        b.branch_name,
        o.order_type,
        o.order_status,
        o.payment_status,
        o.customer_name,
        o.customer_phone,
        o.subtotal,
        o.discount_amount,
        o.tax_amount,
        o.grand_total,
        o.amount_paid,
        o.balance_due,
        o.placed_at,
        o.completed_at,
        o.created_at,
        (
          SELECT COUNT(*)
          FROM order_items oi
          WHERE oi.order_id = o.id
            AND oi.restaurant_id = o.restaurant_id
        ) AS item_count
      FROM orders o
      INNER JOIN branches b
        ON b.id = o.branch_id
        AND b.restaurant_id = o.restaurant_id
      WHERE ${whereClause}
      ORDER BY o.created_at DESC, o.id DESC
    `);

    return res.json({
      success: true,
      count: result.recordset.length,
      orders: result.recordset,
    });
  } catch (error) {
    console.error("Get orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load orders.",
    });
  }
};

// ==========================================
// GET SINGLE ORDER DETAILS
// GET /api/orders/:id
// ==========================================

exports.getOrderDetails = async (req, res) => {
  try {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const membership = await getMembership(
      req.user.userId,
      req.user.membershipId,
      req.user.branchId,
    );

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "Active restaurant membership not found.",
      });
    }

    const role = String(membership.role || "").toLowerCase();

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to view order details.",
      });
    }

    const pool = await getPool();

    const conditions = ["o.id = @orderId", "o.restaurant_id = @restaurantId"];

    const request = pool.request();

    request.input("orderId", sql.BigInt, orderId);

    request.input("restaurantId", sql.BigInt, membership.restaurant_id);

    if (membership.branch_id !== null) {
      conditions.push("o.branch_id = @branchId");

      request.input("branchId", sql.BigInt, membership.branch_id);
    }

    const orderResult = await request.query(`
      SELECT TOP (1)
        o.*,
        b.branch_name,
        b.branch_code
      FROM orders o
      INNER JOIN branches b
        ON b.id = o.branch_id
        AND b.restaurant_id = o.restaurant_id
      WHERE ${conditions.join(" AND ")}
    `);

    if (orderResult.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    const order = orderResult.recordset[0];

    const itemsResult = await pool
      .request()
      .input("orderId", sql.BigInt, orderId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("branchId", sql.BigInt, order.branch_id).query(`
        SELECT
          id,
          menu_item_id,
          item_name,
          food_type,
          quantity,
          unit_price,
          gst_rate,
          discount_amount,
          taxable_amount,
          tax_amount,
          line_total,
          item_notes
        FROM order_items
        WHERE order_id = @orderId
          AND restaurant_id = @restaurantId
          AND branch_id = @branchId
        ORDER BY id ASC
      `);

    const paymentsResult = await pool
      .request()
      .input("orderId", sql.BigInt, orderId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("branchId", sql.BigInt, order.branch_id).query(`
        SELECT
          id,
          payment_method,
          payment_status,
          amount,
          transaction_reference,
          payment_notes,
          received_by_user_id,
          paid_at,
          created_at
        FROM order_payments
        WHERE order_id = @orderId
          AND restaurant_id = @restaurantId
          AND branch_id = @branchId
        ORDER BY id ASC
      `);

    return res.json({
      success: true,
      order: {
        ...order,
        items: itemsResult.recordset,
        payments: paymentsResult.recordset,
      },
    });
  } catch (error) {
    console.error("Get order details error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load order details.",
    });
  }
};

// ==========================================
// UPDATE ORDER STATUS
// PATCH /api/orders/:id/status
// ==========================================

exports.updateOrderStatus = async (req, res) => {
  let transaction;
  let transactionStarted = false;

  try {
    const orderId = Number(req.params.id);
    const { order_status } = req.body;

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    if (!validStatuses.includes(order_status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status.",
      });
    }

    const membership = await getMembership(
      req.user.userId,
      req.user.membershipId,
      req.user.branchId,
    );

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "Active restaurant membership not found.",
      });
    }

    const role = String(membership.role || "").toLowerCase();

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to update orders.",
      });
    }

    const pool = await getPool();

    transaction = new sql.Transaction(pool);

    await transaction.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    transactionStarted = true;

    // Build the order lookup conditions.
    const conditions = ["id = @orderId", "restaurant_id = @restaurantId"];

    const orderRequest = new sql.Request(transaction);

    orderRequest.input("orderId", sql.BigInt, orderId);

    orderRequest.input("restaurantId", sql.BigInt, membership.restaurant_id);

    if (membership.branch_id !== null) {
      conditions.push("branch_id = @branchId");

      orderRequest.input("branchId", sql.BigInt, membership.branch_id);
    }

    // Lock this order while checking and updating its status.
    const orderResult = await orderRequest.query(`
      SELECT TOP (1)
        id,
        order_status,
        order_type,
        table_id,
        branch_id
      FROM orders WITH (UPDLOCK, ROWLOCK)
      WHERE ${conditions.join(" AND ")}
    `);

    if (orderResult.recordset.length === 0) {
      await transaction.rollback();
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    const currentOrder = orderResult.recordset[0];
    const currentStatus = currentOrder.order_status;

    // General order status transitions.
    const allowedTransitions = {
      DRAFT: ["PLACED", "CANCELLED"],
      PLACED: ["PREPARING", "CANCELLED"],
      PREPARING: ["READY", "CANCELLED"],
      READY: ["SERVED", "COMPLETED", "CANCELLED"],
      SERVED: ["COMPLETED", "CANCELLED"],
      COMPLETED: [],
      CANCELLED: [],
    };

    // Role-specific status transitions.
    const roleTransitions = {
      owner: allowedTransitions,
      admin: allowedTransitions,
      manager: allowedTransitions,

      cashier: {
        DRAFT: ["PLACED", "CANCELLED"],
        PLACED: ["CANCELLED"],
        PREPARING: [],
        READY: ["SERVED", "COMPLETED"],
        SERVED: ["COMPLETED"],
        COMPLETED: [],
        CANCELLED: [],
      },

      captain: {
        DRAFT: [],
        PLACED: [],
        PREPARING: [],
        READY: ["SERVED"],
        SERVED: [],
        COMPLETED: [],
        CANCELLED: [],
      },

      kitchen: {
        DRAFT: [],
        PLACED: ["PREPARING"],
        PREPARING: ["READY"],
        READY: [],
        SERVED: [],
        COMPLETED: [],
        CANCELLED: [],
      },
    };

    const roleAllowedTransitions = roleTransitions[role] || {};
    const permittedNextStatuses = roleAllowedTransitions[currentStatus] || [];

    if (!permittedNextStatuses.includes(order_status)) {
      await transaction.rollback();
      transactionStarted = false;

      return res.status(403).json({
        success: false,
        message: `Your role (${role}) cannot change order status from ${currentStatus} to ${order_status}.`,
      });
    }

    let inventoryConsumption = {
      deductedItems: [],
      missingRecipeItems: [],
      totalCost: 0,
      journalEntry: null,
    };

    // Deduct recipe ingredients exactly once, only on READY -> COMPLETED.

    // Complete the order without ever deducting the same inventory twice.
    if (
      ["READY", "SERVED"].includes(currentStatus) &&
      order_status === "COMPLETED"
    ) {
      const orderItemsResult = await new sql.Request(transaction)
        .input("orderId", sql.BigInt, orderId)
        .input("restaurantId", sql.BigInt, membership.restaurant_id)
        .input("branchId", sql.BigInt, currentOrder.branch_id).query(`
          SELECT
            menu_item_id,
            item_name,
            quantity
          FROM order_items
          WHERE order_id = @orderId
            AND restaurant_id = @restaurantId
            AND branch_id = @branchId
          ORDER BY id
        `);

      const recipeResult = await getRequirements(
        transaction,
        membership.restaurant_id,
        currentOrder.branch_id,
        orderItemsResult.recordset,
      );

      const requirements = recipeResult.requirements || [];
      inventoryConsumption.missingRecipeItems =
        recipeResult.missingRecipeItems || [];

      // Read existing usage records for this order.
      const usageResult = await new sql.Request(transaction)
        .input("restaurantId", sql.BigInt, membership.restaurant_id)
        .input("branchId", sql.BigInt, currentOrder.branch_id)
        .input("orderId", sql.BigInt, orderId).query(`
          SELECT
            inventory_item_id,
            quantity,
            unit_cost,
            quantity_after
          FROM stock_transactions WITH (UPDLOCK, HOLDLOCK)
          WHERE restaurant_id = @restaurantId
            AND branch_id = @branchId
            AND reference_type = 'ORDER'
            AND reference_id = @orderId
            AND transaction_type = 'USAGE'
        `);

      const existingUsage = usageResult.recordset || [];

      let totalCost = 0;

      if (existingUsage.length > 0) {
        // Existing deductions must match the current recipe requirements.
        const existingMap = new Map(
          existingUsage.map((item) => [Number(item.inventory_item_id), item]),
        );

        const requirementMap = new Map(
          requirements.map((item) => [Number(item.inventory_item_id), item]),
        );

        const mismatch = [];

        for (const requirement of requirements) {
          const existing = existingMap.get(
            Number(requirement.inventory_item_id),
          );

          if (!existing) {
            mismatch.push(requirement.item_name);
            continue;
          }

          const existingQuantity = roundQuantity(Number(existing.quantity));

          const requiredQuantity = roundQuantity(
            Number(requirement.required_quantity),
          );

          if (existingQuantity !== requiredQuantity) {
            mismatch.push(requirement.item_name);
          }

          if (
            !Number.isFinite(Number(existing.unit_cost)) ||
            Number(existing.unit_cost) < 0
          ) {
            mismatch.push(`${requirement.item_name} (invalid unit cost)`);
          }
        }

        // Also detect usage records that are not part of the current recipe.
        for (const existing of existingUsage) {
          if (!requirementMap.has(Number(existing.inventory_item_id))) {
            mismatch.push(
              `Unexpected inventory item ${existing.inventory_item_id}`,
            );
          }
        }

        if (
          mismatch.length > 0 ||
          existingUsage.length !== requirements.length
        ) {
          const error = new Error(
            `Existing inventory usage does not match the recipe requirements for order ${orderId}. Stock was not changed. Please reconcile these records before completing the order.`,
          );

          error.statusCode = 409;
          throw error;
        }

        // Reuse existing deductions. Do not update stock or insert transactions.
        for (const requirement of requirements) {
          const existing = existingMap.get(
            Number(requirement.inventory_item_id),
          );

          const quantity = Number(existing.quantity);
          const unitCost = Number(existing.unit_cost);

          const lineCost = Number((quantity * unitCost).toFixed(2));

          totalCost += lineCost;

          inventoryConsumption.deductedItems.push({
            inventory_item_id: requirement.inventory_item_id,
            item_name: requirement.item_name,
            unit: requirement.unit,
            quantity_deducted: quantity,
            quantity_remaining: Number(existing.quantity_after),
            unit_cost: unitCost,
            total_cost: lineCost,
            already_deducted: true,
          });
        }
      } else {
        // No previous usage exists: perform the normal stock deduction.
        const lockedStocks = [];
        const insufficient = [];

        for (const requirement of requirements) {
          const stockResult = await new sql.Request(transaction)
            .input("restaurantId", sql.BigInt, membership.restaurant_id)
            .input("branchId", sql.BigInt, currentOrder.branch_id)
            .input("itemId", sql.BigInt, requirement.inventory_item_id).query(`
              SELECT TOP (1)
                id,
                current_quantity,
                average_cost
              FROM branch_inventory WITH (UPDLOCK, HOLDLOCK)
              WHERE restaurant_id = @restaurantId
                AND branch_id = @branchId
                AND inventory_item_id = @itemId
                AND is_active = 1
            `);

          const stock = stockResult.recordset[0] || null;
          const available = stock ? Number(stock.current_quantity || 0) : 0;

          const required = Number(requirement.required_quantity);

          if (!stock || available + 0.000001 < required) {
            insufficient.push({
              inventory_item_id: requirement.inventory_item_id,
              item_name: requirement.item_name,
              unit: requirement.unit,
              required_quantity: required,
              available_quantity: available,
              short_quantity: roundQuantity(Math.max(0, required - available)),
            });
          } else {
            lockedStocks.push({
              ...requirement,
              stock_id: stock.id,
              quantity_before: available,
              quantity_after: roundQuantity(available - required),
              average_cost: Number(stock.average_cost || 0),
            });
          }
        }

        if (insufficient.length > 0) {
          const error = new Error(
            "Insufficient ingredient stock. Order was not completed.",
          );

          error.statusCode = 409;
          error.stockShortages = insufficient;
          throw error;
        }

        for (const item of lockedStocks) {
          const lineCost = Number(
            (item.required_quantity * item.average_cost).toFixed(2),
          );

          totalCost += lineCost;

          await new sql.Request(transaction)
            .input("stockId", sql.BigInt, item.stock_id)
            .input("restaurantId", sql.BigInt, membership.restaurant_id)
            .input("branchId", sql.BigInt, currentOrder.branch_id)
            .input("quantityAfter", sql.Decimal(18, 3), item.quantity_after)
            .query(`
              UPDATE branch_inventory
              SET current_quantity = @quantityAfter
              WHERE id = @stockId
                AND restaurant_id = @restaurantId
                AND branch_id = @branchId
            `);

          await new sql.Request(transaction)
            .input("restaurantId", sql.BigInt, membership.restaurant_id)
            .input("branchId", sql.BigInt, currentOrder.branch_id)
            .input("itemId", sql.BigInt, item.inventory_item_id)
            .input("quantity", sql.Decimal(18, 3), item.required_quantity)
            .input("before", sql.Decimal(18, 3), item.quantity_before)
            .input("after", sql.Decimal(18, 3), item.quantity_after)
            .input("unitCost", sql.Decimal(18, 2), item.average_cost)
            .input("orderId", sql.BigInt, orderId)
            .input("userId", sql.BigInt, req.user.userId)
            .input(
              "notes",
              sql.NVarChar(500),
              `Recipe consumption for order ${orderId}`,
            ).query(`
              INSERT INTO stock_transactions (
                restaurant_id,
                branch_id,
                inventory_item_id,
                transaction_type,
                quantity,
                quantity_before,
                quantity_after,
                unit_cost,
                reference_type,
                reference_id,
                notes,
                created_by_user_id
              )
              VALUES (
                @restaurantId,
                @branchId,
                @itemId,
                'USAGE',
                @quantity,
                @before,
                @after,
                @unitCost,
                'ORDER',
                @orderId,
                @notes,
                @userId
              )
            `);

          inventoryConsumption.deductedItems.push({
            inventory_item_id: item.inventory_item_id,
            item_name: item.item_name,
            unit: item.unit,
            quantity_deducted: item.required_quantity,
            quantity_remaining: item.quantity_after,
            unit_cost: item.average_cost,
            total_cost: lineCost,
            already_deducted: false,
          });
        }
      }

      totalCost = Number(totalCost.toFixed(2));
      inventoryConsumption.totalCost = totalCost;

      // Create or reuse the COGS journal entry.
      if (totalCost > 0) {
        const journalResult = await new sql.Request(transaction)
          .input("restaurantId", sql.BigInt, membership.restaurant_id)
          .input("branchId", sql.BigInt, currentOrder.branch_id)
          .input("orderId", sql.BigInt, orderId).query(`
            SELECT TOP (1)
              id,
              entry_number,
              status
            FROM journal_entries WITH (UPDLOCK, HOLDLOCK)
            WHERE restaurant_id = @restaurantId
              AND branch_id = @branchId
              AND source_type = 'ORDER_COGS'
              AND source_id = @orderId
            ORDER BY id DESC
          `);

        const existingJournal = journalResult.recordset[0] || null;

        if (existingJournal) {
          if (existingJournal.status !== "POSTED") {
            const error = new Error(
              `An existing COGS journal entry for order ${orderId} is not POSTED. Please reconcile it before completing the order.`,
            );

            error.statusCode = 409;
            throw error;
          }

          inventoryConsumption.journalEntry = {
            journalId: existingJournal.id,
            entryNumber: existingJournal.entry_number,
            status: existingJournal.status,
            reused: true,
          };
        } else {
          inventoryConsumption.journalEntry = await createJournalEntry(
            transaction,
            {
              restaurantId: membership.restaurant_id,
              branchId: currentOrder.branch_id,
              entryDate: new Date().toISOString().slice(0, 10),
              description: `Recipe ingredient consumption for order ${orderId}`,
              sourceType: "ORDER_COGS",
              sourceId: orderId,
              userId: req.user.userId,
              lines: [
                {
                  accountCode: "5001",
                  debit: totalCost,
                  credit: 0,
                  description: `Cost of goods sold for order ${orderId}`,
                },
                {
                  accountCode: "1004",
                  debit: 0,
                  credit: totalCost,
                  description: `Inventory consumed for order ${orderId}`,
                },
              ],
            },
          );
        }
      }
    }

    // Update the order status.
    const updateRequest = new sql.Request(transaction);

    updateRequest.input("newStatus", sql.NVarChar(30), order_status);

    updateRequest.input("orderId", sql.BigInt, orderId);

    updateRequest.input("restaurantId", sql.BigInt, membership.restaurant_id);

    if (membership.branch_id !== null) {
      updateRequest.input("branchId", sql.BigInt, membership.branch_id);
    }

    await updateRequest.query(`
    UPDATE orders
    SET
        order_status = @newStatus,

        served_at = CASE
            WHEN @newStatus = 'SERVED' THEN GETDATE()
            ELSE served_at
        END,

        completed_at = CASE
            WHEN @newStatus = 'COMPLETED' THEN GETDATE()
            ELSE completed_at
        END,

        cancelled_at = CASE
            WHEN @newStatus = 'CANCELLED' THEN GETDATE()
            ELSE cancelled_at
        END

    WHERE id = @orderId
        AND restaurant_id = @restaurantId
        ${membership.branch_id !== null ? "AND branch_id = @branchId" : ""}
`);

    let tableReleased = false;

    // Release a dine-in table only when the order is completed/cancelled
    // and no other active order is still using that table.
    const isTerminalStatus =
      order_status === "COMPLETED" || order_status === "CANCELLED";

    if (
      isTerminalStatus &&
      currentOrder.order_type === "DINE_IN" &&
      currentOrder.table_id !== null
    ) {
      // Lock the table row before checking for other active orders.
      const tableResult = await new sql.Request(transaction)
        .input("tableId", sql.BigInt, currentOrder.table_id)
        .input("restaurantId", sql.BigInt, membership.restaurant_id)
        .input("branchId", sql.BigInt, currentOrder.branch_id).query(`
          SELECT
            id,
            status
          FROM dining_tables WITH (UPDLOCK, ROWLOCK)
          WHERE id = @tableId
            AND restaurant_id = @restaurantId
            AND branch_id = @branchId
        `);

      if (
        tableResult.recordset.length > 0 &&
        tableResult.recordset[0].status === "OCCUPIED"
      ) {
        const activeOrdersResult = await new sql.Request(transaction)
          .input("restaurantId", sql.BigInt, membership.restaurant_id)
          .input("branchId", sql.BigInt, currentOrder.branch_id)
          .input("tableId", sql.BigInt, currentOrder.table_id)
          .input("orderId", sql.BigInt, orderId).query(`
            SELECT TOP (1)
              id
            FROM orders
            WHERE restaurant_id = @restaurantId
              AND branch_id = @branchId
              AND table_id = @tableId
              AND id <> @orderId
              AND order_status IN (
                'DRAFT',
                'PLACED',
                'PREPARING',
                'READY',
                'SERVED'
              )
          `);

        if (activeOrdersResult.recordset.length === 0) {
          const releaseResult = await new sql.Request(transaction)
            .input("tableId", sql.BigInt, currentOrder.table_id)
            .input("restaurantId", sql.BigInt, membership.restaurant_id)
            .input("branchId", sql.BigInt, currentOrder.branch_id).query(`
              UPDATE dining_tables
              SET status = 'AVAILABLE'
              WHERE id = @tableId
                AND restaurant_id = @restaurantId
                AND branch_id = @branchId
                AND status = 'OCCUPIED'
            `);

          tableReleased = releaseResult.rowsAffected[0] === 1;
        }
      }
    }

    await transaction.commit();
    transactionStarted = false;

    return res.json({
      success: true,
      message: "Order status updated successfully.",
      order: {
        id: orderId,
        previous_status: currentStatus,
        order_status,
      },
      inventory: inventoryConsumption,
      table: currentOrder.table_id
        ? {
            id: currentOrder.table_id,
            released: tableReleased,
            status: tableReleased ? "AVAILABLE" : undefined,
          }
        : null,
    });
  } catch (error) {
    if (transaction && transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Order status rollback error:", rollbackError);
      }
    }

    if (error.stockShortages) {
      return res.status(error.statusCode || 409).json({
        success: false,
        message: error.message,
        shortages: error.stockShortages,
      });
    }

    console.error("Update order status error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Unable to update order status.",
    });
  }
};

// ==========================================
// CREATE PARCEL REQUEST
// POST /api/orders/:id/parcel
// ==========================================

exports.createParcelConversion = async (req, res) => {
  let transaction;
  let transactionStarted = false;

  try {
    const orderId = Number(req.params.id);
    const { items, notes } = req.body;

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Select at least one item for the parcel.",
      });
    }

    const seenItemIds = new Set();

    for (const item of items) {
      const itemId = Number(item.order_item_id);
      const quantity = Number(item.packed_quantity);

      if (
        !Number.isSafeInteger(itemId) ||
        itemId <= 0 ||
        !Number.isFinite(quantity) ||
        quantity <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid parcel item or quantity.",
        });
      }

      if (seenItemIds.has(itemId)) {
        return res.status(400).json({
          success: false,
          message: "Duplicate order item selected.",
        });
      }

      seenItemIds.add(itemId);
    }

    const membership = await getMembership(
      req.user.userId,
      req.user.membershipId,
      req.user.branchId,
    );

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "Active restaurant membership not found.",
      });
    }

    const role = String(membership.role || "").toLowerCase();

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to create parcel requests.",
      });
    }

    const pool = await getPool();
    transaction = new sql.Transaction(pool);

    await transaction.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    transactionStarted = true;

    const orderRequest = new sql.Request(transaction);

    orderRequest
      .input("orderId", sql.BigInt, orderId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id);

    const branchCondition =
      membership.branch_id !== null ? "AND branch_id = @branchId" : "";

    if (membership.branch_id !== null) {
      orderRequest.input("branchId", sql.BigInt, membership.branch_id);
    }

    const orderResult = await orderRequest.query(`
      SELECT TOP (1)
        id,
        restaurant_id,
        branch_id,
        order_type,
        order_status
      FROM orders WITH (UPDLOCK, HOLDLOCK)
      WHERE id = @orderId
        AND restaurant_id = @restaurantId
        ${branchCondition}
    `);

    if (orderResult.recordset.length === 0) {
      await transaction.rollback();
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    const order = orderResult.recordset[0];

    if (order.order_type !== "DINE_IN") {
      await transaction.rollback();
      transactionStarted = false;

      return res.status(400).json({
        success: false,
        message: "Parcel conversion is available only for dine-in orders.",
      });
    }

    if (order.order_status !== "SERVED") {
      await transaction.rollback();
      transactionStarted = false;

      return res.status(400).json({
        success: false,
        message: "The order must be served before requesting a parcel.",
      });
    }

    const existingParcel = await new sql.Request(transaction)
      .input("orderId", sql.BigInt, orderId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("branchId", sql.BigInt, order.branch_id).query(`
        SELECT TOP (1) id
        FROM order_parcel_conversions WITH (UPDLOCK, HOLDLOCK)
        WHERE order_id = @orderId
          AND restaurant_id = @restaurantId
          AND branch_id = @branchId
          AND parcel_status <> 'CANCELLED'
      `);

    if (existingParcel.recordset.length > 0) {
      await transaction.rollback();
      transactionStarted = false;

      return res.status(409).json({
        success: false,
        message: "A parcel request already exists for this order.",
      });
    }

    // Load original order item quantities.
    const orderItemsResult = await new sql.Request(transaction)
      .input("orderId", sql.BigInt, orderId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("branchId", sql.BigInt, order.branch_id).query(`
        SELECT id, quantity, item_name
        FROM order_items
        WHERE order_id = @orderId
          AND restaurant_id = @restaurantId
          AND branch_id = @branchId
      `);

    const orderItemsMap = new Map(
      orderItemsResult.recordset.map((item) => [Number(item.id), item]),
    );

    let totalPackedQuantity = 0;

    for (const item of items) {
      const originalItem = orderItemsMap.get(Number(item.order_item_id));

      if (!originalItem) {
        throw new Error(
          `Order item ${item.order_item_id} does not belong to this order.`,
        );
      }

      if (Number(item.packed_quantity) > Number(originalItem.quantity)) {
        throw new Error(
          `Packed quantity exceeds the ordered quantity for ${originalItem.item_name}.`,
        );
      }

      totalPackedQuantity += Number(item.packed_quantity);
    }

    // Read packaging settings for this branch.
    const settingsResult = await new sql.Request(transaction)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("branchId", sql.BigInt, order.branch_id).query(`
        SELECT TOP (1)
          packaging_charge_enabled,
          packaging_charge_type,
          packaging_charge_amount
        FROM branch_settings
        WHERE restaurant_id = @restaurantId
          AND branch_id = @branchId
      `);

    const settings = settingsResult.recordset[0];

    if (!settings) {
      throw new Error("Branch packaging settings were not found.");
    }

    const chargeEnabled = Boolean(settings.packaging_charge_enabled);
    const chargeType = settings.packaging_charge_type;
    const chargeRate = Number(settings.packaging_charge_amount);

    if (!["PER_PARCEL", "PER_ITEM"].includes(chargeType)) {
      throw new Error("Invalid packaging charge type in branch settings.");
    }

    if (!Number.isFinite(chargeRate) || chargeRate < 0) {
      throw new Error("Invalid packaging charge amount in branch settings.");
    }

    const packagingChargeTotal = chargeEnabled
      ? Number(
          (chargeType === "PER_PARCEL"
            ? chargeRate
            : chargeRate * totalPackedQuantity
          ).toFixed(2),
        )
      : 0;

    // Create parcel conversion.
    const parcelResult = await new sql.Request(transaction)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("branchId", sql.BigInt, order.branch_id)
      .input("orderId", sql.BigInt, orderId)
      .input("chargeType", sql.NVarChar(20), chargeType)
      .input("chargeAmount", sql.Decimal(12, 2), chargeEnabled ? chargeRate : 0)
      .input("chargeTotal", sql.Decimal(12, 2), packagingChargeTotal)
      .input("userId", sql.BigInt, req.user.userId)
      .input("notes", sql.NVarChar(500), notes || null).query(`
        INSERT INTO order_parcel_conversions (
          restaurant_id,
          branch_id,
          order_id,
          parcel_status,
          packaging_charge_type,
          packaging_charge_amount,
          packaging_charge_total,
          requested_at,
          requested_by_user_id,
          notes,
          created_at,
          updated_at
        )
        OUTPUT INSERTED.id
        VALUES (
          @restaurantId,
          @branchId,
          @orderId,
          'REQUESTED',
          @chargeType,
          @chargeAmount,
          @chargeTotal,
          GETDATE(),
          @userId,
          @notes,
          GETDATE(),
          GETDATE()
        )
      `);

    const parcelConversionId = parcelResult.recordset[0].id;

    // Save selected quantities separately.
    for (const item of items) {
      await new sql.Request(transaction)
        .input("conversionId", sql.BigInt, parcelConversionId)
        .input("orderItemId", sql.BigInt, item.order_item_id)
        .input("packedQuantity", sql.Decimal(10, 3), item.packed_quantity)
        .query(`
          INSERT INTO order_parcel_items (
            parcel_conversion_id,
            order_item_id,
            packed_quantity,
            created_at
          )
          VALUES (
            @conversionId,
            @orderItemId,
            @packedQuantity,
            GETDATE()
          )
        `);
    }

    await transaction.commit();
    transactionStarted = false;

    return res.status(201).json({
      success: true,
      message: "Parcel request created successfully.",
      parcel: {
        id: parcelConversionId,
        order_id: orderId,
        parcel_status: "REQUESTED",
        items,
        packaging_charge_enabled: chargeEnabled,
        packaging_charge_type: chargeType,
        packaging_charge_amount: chargeEnabled ? chargeRate : 0,
        packaging_charge_total: packagingChargeTotal,
      },
    });
  } catch (error) {
    if (transaction && transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Parcel request rollback error:", rollbackError);
      }
    }

    console.error("Create parcel request error:", error);

    return res
      .status(error.message?.startsWith("Order item") ? 400 : 500)
      .json({
        success: false,
        message: error.message || "Unable to create parcel request.",
      });
  }
};

// ==========================================
// MARK PARCEL AS PACKED
// PATCH /api/orders/:id/parcel/packed
// ==========================================

exports.markParcelPacked = async (req, res) => {
  try {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const membership = await getMembership(
      req.user.userId,
      req.user.membershipId,
      req.user.branchId,
    );

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "Active restaurant membership not found.",
      });
    }

    const role = String(membership.role || "").toLowerCase();

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to pack parcels.",
      });
    }

    const pool = await getPool();
    const request = pool.request();

    request
      .input("orderId", sql.BigInt, orderId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("userId", sql.BigInt, req.user.userId);

    const branchCondition =
      membership.branch_id !== null ? "AND branch_id = @branchId" : "";

    if (membership.branch_id !== null) {
      request.input("branchId", sql.BigInt, membership.branch_id);
    }

    const result = await request.query(`
      UPDATE order_parcel_conversions
      SET
        parcel_status = 'PACKED',
        packed_at = GETDATE(),
        packed_by_user_id = @userId,
        updated_at = GETDATE()
      WHERE order_id = @orderId
        AND restaurant_id = @restaurantId
        ${branchCondition}
        AND parcel_status = 'REQUESTED'
    `);

    if (result.rowsAffected[0] === 0) {
      return res.status(409).json({
        success: false,
        message: "Parcel request not found or already packed.",
      });
    }

    return res.json({
      success: true,
      message: "Parcel marked as packed successfully.",
      parcel_status: "PACKED",
    });
  } catch (error) {
    console.error("Mark parcel packed error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to mark parcel as packed.",
    });
  }
};

// ==========================================
// HAND OVER PARCEL
// PATCH /api/orders/:id/parcel/hand-over
// ==========================================

exports.handOverParcel = async (req, res) => {
  try {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const membership = await getMembership(
      req.user.userId,
      req.user.membershipId,
      req.user.branchId,
    );

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "Active restaurant membership not found.",
      });
    }

    const role = String(membership.role || "").toLowerCase();

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to hand over parcels.",
      });
    }

    const pool = await getPool();
    const request = pool.request();

    request
      .input("orderId", sql.BigInt, orderId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id);

    const branchCondition =
      membership.branch_id !== null ? "AND branch_id = @branchId" : "";

    if (membership.branch_id !== null) {
      request.input("branchId", sql.BigInt, membership.branch_id);
    }

    const result = await request.query(`
      UPDATE order_parcel_conversions
      SET
        parcel_status = 'HANDED_OVER',
        handed_over_at = GETDATE(),
        updated_at = GETDATE()
      WHERE order_id = @orderId
        AND restaurant_id = @restaurantId
        ${branchCondition}
        AND parcel_status = 'PACKED'
    `);

    if (result.rowsAffected[0] === 0) {
      return res.status(409).json({
        success: false,
        message: "Parcel must be marked as packed before handover.",
      });
    }

    return res.json({
      success: true,
      message: "Parcel handed over successfully.",
      parcel_status: "HANDED_OVER",
    });
  } catch (error) {
    console.error("Hand over parcel error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to hand over parcel.",
    });
  }
};
