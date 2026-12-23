const { sql, getPool } = require("../config/sqlServer");

const branchAccess = async (req, res, next) => {
  try {
    const { userId, membershipId, restaurantId } = req.user || {};

    if (!userId || !membershipId || !restaurantId) {
      return res.status(401).json({
        success: false,
        message: "Invalid login membership.",
      });
    }

    const branchId = Number(req.params.branchId);

    if (!Number.isSafeInteger(branchId) || branchId <= 0) {
      return res.status(400).json({
        success: false,
        message: "A valid branch must be selected.",
      });
    }

    const pool = await getPool();

    const membershipResult = await pool
      .request()
      .input("userId", sql.BigInt, userId)
      .input("membershipId", sql.BigInt, membershipId)
      .input("restaurantId", sql.BigInt, restaurantId).query(`
        SELECT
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
      return res.status(403).json({
        success: false,
        message: "Active restaurant membership not found.",
      });
    }

    const membership = membershipResult.recordset[0];
    const role = String(membership.role || "")
      .trim()
      .toLowerCase();

    if (!["owner", "admin", "manager"].includes(role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have branch access.",
      });
    }

    const branchResult = await pool
      .request()
      .input("branchId", sql.BigInt, branchId)
      .input("restaurantId", sql.BigInt, restaurantId).query(`
        SELECT id, branch_name
        FROM branches
        WHERE id = @branchId
          AND restaurant_id = @restaurantId
          AND is_active = 1
      `);

    if (!branchResult.recordset.length) {
      return res.status(404).json({
        success: false,
        message: "Branch not found or inactive.",
      });
    }

    // Owner and Admin can access every active branch
    // in their authenticated restaurant.
    if (role === "manager") {
      const assignmentResult = await pool
        .request()
        .input("membershipId", sql.BigInt, membershipId)
        .input("restaurantId", sql.BigInt, restaurantId)
        .input("branchId", sql.BigInt, branchId).query(`
          SELECT TOP (1) branch_id
          FROM membership_branches
          WHERE membership_id = @membershipId
            AND restaurant_id = @restaurantId
            AND branch_id = @branchId
        `);

      if (!assignmentResult.recordset.length) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this branch.",
        });
      }
    }

    req.branchAccess = {
      userId,
      membershipId,
      restaurantId: Number(restaurantId),
      branchId,
      role,
      branch: branchResult.recordset[0],
    };

    // Maintain compatibility with the existing Finance controller.
    req.finance = {
      userId,
      membershipId,
      restaurantId: Number(restaurantId),
      branchId,
      role,
    };

    next();
  } catch (error) {
    console.error("Branch access error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify branch access.",
    });
  }
};

module.exports = branchAccess;
