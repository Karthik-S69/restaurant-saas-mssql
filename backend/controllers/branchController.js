
const { sql, getPool } = require("../config/sqlServer");

// Find the logged-in user's active membership.
// Respect the selected restaurant when x-restaurant-id is provided.
async function getMembership(userId, requestedRestaurantId = null) {
  const pool = await getPool();
  const request = pool.request();

  request.input("userId", sql.BigInt, userId);

  let query = `
    SELECT TOP (1) restaurant_id, role
    FROM restaurant_memberships
    WHERE user_id = @userId
      AND status = 'active'
  `;

  if (requestedRestaurantId) {
    request.input("restaurantId", sql.BigInt, requestedRestaurantId);
    query += ` AND restaurant_id = @restaurantId`;
  }

  query += ` ORDER BY restaurant_id ASC`;

  const result = await request.query(query);
  return result.recordset[0] || null;
}

// Get the exact active membership from the authenticated JWT.
async function getRequestMembership(req) {
  if (!req.user?.userId || !req.user?.membershipId) {
    return null;
  }

  const pool = await getPool();

  const result = await pool
    .request()
    .input("userId", sql.BigInt, req.user.userId)
    .input("membershipId", sql.BigInt, req.user.membershipId)
    .input("restaurantId", sql.BigInt, req.user.restaurantId)
    .query(`
      SELECT
        id AS membership_id,
        user_id,
        restaurant_id,
        role,
        branch_id
      FROM restaurant_memberships
      WHERE id = @membershipId
        AND user_id = @userId
        AND restaurant_id = @restaurantId
        AND status = 'active'
    `);

  return result.recordset[0] || null;
}

// GET: List branches.
// GET: List only branches the authenticated membership can access.
exports.getBranches = async (req, res, next) => {
  try {
    const membership = await getRequestMembership(req);

    if (!membership) {
      return res.status(403).json({
        success: false,
        message: "No active restaurant membership found.",
      });
    }

    const pool = await getPool();

    const result = await pool
      .request()
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("membershipId", sql.BigInt, membership.membership_id)
      .input(
        "role",
        sql.NVarChar(50),
        String(membership.role).toLowerCase()
      )
      .query(`
        SELECT DISTINCT
          b.id,
          b.branch_code,
          b.branch_name,
          b.address,
          b.city,
          b.state,
          b.postal_code,
          b.phone,
          b.is_active
        FROM branches b
        LEFT JOIN membership_branches mb
          ON mb.branch_id = b.id
         AND mb.membership_id = @membershipId
         AND mb.restaurant_id = b.restaurant_id
        WHERE b.restaurant_id = @restaurantId
          AND b.is_active = 1
          AND (
            @role IN ('owner', 'admin')
            OR mb.branch_id IS NOT NULL
          )
        ORDER BY b.branch_name ASC
      `);

    return res.json({
      success: true,
      branches: result.recordset,
    });
  } catch (error) {
    next(error);
  }
};

// POST: Create branch.
exports.createBranch = async (req, res, next) => {
  try {
    const membership = await getRequestMembership(req);

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "No active restaurant membership found."
      });
    }

    if (!["owner", "admin"].includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to create branches."
      });
    }

    const {
      branch_code,
      branch_name,
      address,
      city,
      state,
      postal_code,
      phone
    } = req.body;

    if (!branch_code?.trim() || !branch_name?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Branch code and branch name are required."
      });
    }

    const pool = await getPool();

    const result = await pool.request()
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("branchCode", sql.NVarChar(100), branch_code.trim())
      .input("branchName", sql.NVarChar(150), branch_name.trim())
      .input("address", sql.NVarChar(sql.MAX), address || null)
      .input("city", sql.NVarChar(100), city || null)
      .input("state", sql.NVarChar(100), state || null)
      .input("postalCode", sql.NVarChar(30), postal_code || null)
      .input("phone", sql.NVarChar(30), phone || null)
      .query(`
        INSERT INTO branches (
          restaurant_id,
          branch_code,
          branch_name,
          address,
          city,
          state,
          postal_code,
          phone
        )
        OUTPUT INSERTED.id
        VALUES (
          @restaurantId,
          @branchCode,
          @branchName,
          @address,
          @city,
          @state,
          @postalCode,
          @phone
        )
      `);

    return res.status(201).json({
      success: true,
      message: "Branch created successfully.",
      branchId: result.recordset[0].id
    });
  } catch (error) {
    if ([2601, 2627].includes(error.number)) {
      return res.status(409).json({
        success: false,
        message: "This branch code already exists in your restaurant."
      });
    }

    next(error);
  }
};

// PUT: Update branch.
exports.updateBranch = async (req, res, next) => {
  try {
    const membership = await getRequestMembership(req);

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "No active restaurant membership found."
      });
    }

    if (!["owner", "admin"].includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to update branches."
      });
    }

    const allowedFields = [
      "branch_code",
      "branch_name",
      "address",
      "city",
      "state",
      "postal_code",
      "phone"
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updates[field] =
          typeof req.body[field] === "string"
            ? req.body[field].trim() || null
            : req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid fields provided."
      });
    }

    if (updates.branch_code !== undefined && !updates.branch_code) {
      return res.status(400).json({
        success: false,
        message: "Branch code is required."
      });
    }

    if (updates.branch_name !== undefined && !updates.branch_name) {
      return res.status(400).json({
        success: false,
        message: "Branch name is required."
      });
    }

    const pool = await getPool();
    const request = pool.request();

    request.input("branchId", sql.BigInt, req.params.id);
    request.input("restaurantId", sql.BigInt, membership.restaurant_id);

    const fields = Object.keys(updates);

    const setClause = fields.map((field, index) => {
      request.input(`value${index}`, sql.NVarChar(sql.MAX), updates[field]);
      return `[${field}] = @value${index}`;
    }).join(", ");

    const result = await request.query(`
      UPDATE branches
      SET ${setClause}
      OUTPUT INSERTED.id
      WHERE id = @branchId
        AND restaurant_id = @restaurantId
    `);

    if (result.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Branch not found or no changes were made."
      });
    }

    return res.json({
      success: true,
      message: "Branch updated successfully."
    });
  } catch (error) {
    if ([2601, 2627].includes(error.number)) {
      return res.status(409).json({
        success: false,
        message: "This branch code already exists."
      });
    }

    next(error);
  }
};

// PATCH: Activate or deactivate branch.
exports.updateBranchStatus = async (req, res, next) => {
  try {
    const membership = await getRequestMembership(req);

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "No active restaurant membership found."
      });
    }

    if (!["owner", "admin"].includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to change branch status."
      });
    }

    const { is_active } = req.body;

    if (![0, 1, true, false].includes(is_active)) {
      return res.status(400).json({
        success: false,
        message: "is_active must be true, false, 1 or 0."
      });
    }

    const pool = await getPool();

    const result = await pool.request()
      .input("isActive", sql.Bit, is_active ? 1 : 0)
      .input("branchId", sql.BigInt, req.params.id)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        UPDATE branches
        SET is_active = @isActive
        OUTPUT INSERTED.id
        WHERE id = @branchId
          AND restaurant_id = @restaurantId
      `);

    if (result.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Branch not found."
      });
    }

    return res.json({
      success: true,
      message: is_active
        ? "Branch activated successfully."
        : "Branch deactivated successfully."
    });
  } catch (error) {
    next(error);
  }
};
