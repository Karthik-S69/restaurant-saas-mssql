
const { sql, getPool } = require("../config/sqlServer");
const bcrypt = require("bcryptjs");

const managementRoles = ["owner", "admin", "manager"];
const staffRoles = ["manager", "cashier", "captain", "kitchen", "staff"];

function validId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function canManageRole(actorRole, targetRole) {
  if (!staffRoles.includes(targetRole)) return false;

  if (actorRole === "manager" && targetRole === "manager") {
    return false;
  }

  return managementRoles.includes(actorRole);
}

// Get the exact active membership selected during login.
async function getMembership(req) {
  if (!req.user?.membershipId) return null;

  const pool = await getPool();

  const result = await pool.request()
    .input("membershipId", sql.BigInt, req.user.membershipId)
    .input("userId", sql.BigInt, req.user.userId)
    .query(`
      SELECT TOP (1)
        id AS membership_id,
        restaurant_id,
        user_id,
        role,
        branch_id,
        status
      FROM restaurant_memberships
      WHERE id = @membershipId
        AND user_id = @userId
        AND status = 'active'
    `);

  return result.recordset[0] || null;
}

// Get branches assigned to a membership.
async function getAssignedBranches(membershipId, restaurantId) {
  const pool = await getPool();

  const result = await pool.request()
    .input("membershipId", sql.BigInt, membershipId)
    .input("restaurantId", sql.BigInt, restaurantId)
    .query(`
      SELECT mb.branch_id
      FROM membership_branches mb
      INNER JOIN branches b
        ON b.id = mb.branch_id
       AND b.restaurant_id = mb.restaurant_id
      WHERE mb.membership_id = @membershipId
        AND mb.restaurant_id = @restaurantId
        AND b.is_active = 1
    `);

  return result.recordset.map(row => Number(row.branch_id));
}

function normalizeBranchIds(body) {
  let values;

  if (Array.isArray(body.branch_ids)) {
    values = body.branch_ids;
  } else if (body.branch_id !== undefined && body.branch_id !== null) {
    values = [body.branch_id];
  } else {
    return null;
  }

  const ids = values.map(validId);

  if (
    ids.length === 0 ||
    ids.some(id => id === null) ||
    new Set(ids).size !== ids.length
  ) {
    return null;
  }

  return ids;
}

async function validateBranches(restaurantId, branchIds) {
  const pool = await getPool();

  const result = await pool.request()
    .input("restaurantId", sql.BigInt, restaurantId)
    .query(`
      SELECT id
      FROM branches
      WHERE restaurant_id = @restaurantId
        AND is_active = 1
    `);

  const validBranches = new Set(
    result.recordset.map(row => Number(row.id))
  );

  return branchIds.every(id => validBranches.has(id));
}

function branchesWithinManagerAccess(actorRole, assignedBranches, requestedBranches) {
  if (actorRole !== "manager") return true;

  return requestedBranches.every(id => assignedBranches.includes(id));
}

function hasBranchOverlap(first, second) {
  return first.some(id => second.includes(id));
}

// ======================================================
// GET STAFF
// GET /api/staff
// ======================================================

exports.getStaff = async (req, res) => {
  try {
    const membership = await getMembership(req);

    if (!membership || !managementRoles.includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to view staff."
      });
    }

    const pool = await getPool();

    const managerBranches =
      membership.role === "manager"
        ? await getAssignedBranches(
            membership.membership_id,
            membership.restaurant_id
          )
        : [];

    const result = await pool.request()
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        SELECT
          u.id AS user_id,
          u.name,
          u.email,
          u.phone,
          u.is_active AS user_is_active,
          rm.id AS membership_id,
          rm.role,
          rm.status,
          rm.branch_id,
          rm.created_at
        FROM restaurant_memberships rm
        INNER JOIN users u
          ON u.id = rm.user_id
        WHERE rm.restaurant_id = @restaurantId
          AND rm.role <> 'owner'
        ORDER BY u.name ASC
      `);

    const branchResult = await pool.request()
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        SELECT
          mb.membership_id,
          b.id AS branch_id,
          b.branch_code,
          b.branch_name,
          b.city,
          b.state
        FROM membership_branches mb
        INNER JOIN branches b
          ON b.id = mb.branch_id
         AND b.restaurant_id = mb.restaurant_id
        WHERE mb.restaurant_id = @restaurantId
          AND b.is_active = 1
        ORDER BY b.branch_name ASC
      `);

    const branchMap = new Map();

    for (const branch of branchResult.recordset) {
      const key = String(branch.membership_id);

      if (!branchMap.has(key)) {
        branchMap.set(key, []);
      }

      branchMap.get(key).push({
        branch_id: branch.branch_id,
        branch_code: branch.branch_code,
        branch_name: branch.branch_name,
        city: branch.city,
        state: branch.state
      });
    }

    let staff = result.recordset.map(person => ({
      ...person,
      branches: branchMap.get(String(person.membership_id)) || []
    }));

    if (membership.role === "manager") {
      staff = staff.filter(person =>
        hasBranchOverlap(
          person.branches.map(branch => Number(branch.branch_id)),
          managerBranches
        )
      );
    }

    return res.json({
      success: true,
      count: staff.length,
      staff
    });

  } catch (error) {
    console.error("Get staff error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load staff."
    });
  }
};

// ======================================================
// CREATE STAFF
// POST /api/staff
// ======================================================

exports.createStaff = async (req, res) => {
  let transaction;

  try {
    const membership = await getMembership(req);

    if (!membership || !managementRoles.includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to add staff."
      });
    }

    const {
      name,
      email,
      phone,
      password,
      role
    } = req.body || {};

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 150
    ) {
      return res.status(400).json({
        success: false,
        message: "Name is required and must not exceed 150 characters."
      });
    }

    if (
      typeof email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address."
      });
    }

    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters."
      });
    }

    if (
      phone !== undefined &&
      phone !== null &&
      (typeof phone !== "string" || phone.length > 30)
    ) {
      return res.status(400).json({
        success: false,
        message: "Phone must be text with a maximum of 30 characters."
      });
    }

    if (!canManageRole(membership.role, role)) {
      return res.status(403).json({
        success: false,
        message: "You cannot assign this staff role."
      });
    }

    const branchIds = normalizeBranchIds(req.body);

    if (!branchIds) {
      return res.status(400).json({
        success: false,
        message: "Please select one or more valid branches."
      });
    }

    const managerBranches =
      membership.role === "manager"
        ? await getAssignedBranches(
            membership.membership_id,
            membership.restaurant_id
          )
        : [];

    if (
      !branchesWithinManagerAccess(
        membership.role,
        managerBranches,
        branchIds
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You can only assign staff to your assigned branches."
      });
    }

    const branchesValid = await validateBranches(
      membership.restaurant_id,
      branchIds
    );

    if (!branchesValid) {
      return res.status(400).json({
        success: false,
        message: "One or more selected branches are invalid or inactive."
      });
    }

    const pool = await getPool();
    const normalizedEmail = email.trim().toLowerCase();

    const existingUsers = await pool.request()
      .input("email", sql.NVarChar(190), normalizedEmail)
      .query(`
        SELECT TOP (1) id
        FROM users
        WHERE email = @email
      `);

    if (existingUsers.recordset.length > 0) {
      return res.status(409).json({
        success: false,
        message: "This email address is already registered."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    transaction = new sql.Transaction(pool);
    await transaction.begin();

    const userResult = await new sql.Request(transaction)
      .input("name", sql.NVarChar(150), name.trim())
      .input("email", sql.NVarChar(190), normalizedEmail)
      .input("phone", sql.NVarChar(30), phone?.trim() || null)
      .input("passwordHash", sql.NVarChar(255), passwordHash)
      .query(`
        INSERT INTO users (
          name,
          email,
          phone,
          password_hash
        )
        OUTPUT INSERTED.id
        VALUES (
          @name,
          @email,
          @phone,
          @passwordHash
        )
      `);

    const userId = userResult.recordset[0].id;

    const membershipResult = await new sql.Request(transaction)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .input("userId", sql.BigInt, userId)
      .input("branchId", sql.BigInt, branchIds[0])
      .input("role", sql.NVarChar(50), role)
      .query(`
        INSERT INTO restaurant_memberships (
          restaurant_id,
          user_id,
          branch_id,
          role,
          status
        )
        OUTPUT INSERTED.id AS membership_id
        VALUES (
          @restaurantId,
          @userId,
          @branchId,
          @role,
          'active'
        )
      `);

    const newMembershipId =
      membershipResult.recordset[0].membership_id;

    for (const branchId of branchIds) {
      await new sql.Request(transaction)
        .input("membershipId", sql.BigInt, newMembershipId)
        .input("restaurantId", sql.BigInt, membership.restaurant_id)
        .input("branchId", sql.BigInt, branchId)
        .query(`
          INSERT INTO membership_branches (
            membership_id,
            restaurant_id,
            branch_id
          )
          VALUES (
            @membershipId,
            @restaurantId,
            @branchId
          )
        `);
    }

    await transaction.commit();
    transaction = null;

    return res.status(201).json({
      success: true,
      message: "Staff member created successfully.",
      user_id: userId,
      membership_id: newMembershipId,
      branch_ids: branchIds
    });

  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Create staff rollback error:", rollbackError);
      }
    }

    console.error("Create staff error:", error);

    if ([2601, 2627].includes(error.number)) {
      return res.status(409).json({
        success: false,
        message: "This email or staff membership already exists."
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create staff member."
    });
  }
};

// ======================================================
// UPDATE STAFF
// PUT /api/staff/:id
// ======================================================

exports.updateStaff = async (req, res) => {
  let transaction;

  try {
    const membership = await getMembership(req);

    if (!membership || !managementRoles.includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to update staff."
      });
    }

    const userId = validId(req.params.id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff ID."
      });
    }

    const pool = await getPool();

    const result = await pool.request()
      .input("userId", sql.BigInt, userId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        SELECT TOP (1)
          rm.id AS membership_id,
          rm.user_id,
          rm.branch_id,
          rm.role,
          rm.status,
          u.name,
          u.phone
        FROM restaurant_memberships rm
        INNER JOIN users u
          ON u.id = rm.user_id
        WHERE rm.user_id = @userId
          AND rm.restaurant_id = @restaurantId
      `);

    if (!result.recordset.length || result.recordset[0].role === "owner") {
      return res.status(404).json({
        success: false,
        message: "Staff member not found."
      });
    }

    const existing = result.recordset[0];

    const existingBranches = await getAssignedBranches(
      existing.membership_id,
      membership.restaurant_id
    );

    if (
      membership.role === "manager" &&
      !hasBranchOverlap(
        existingBranches,
        await getAssignedBranches(
          membership.membership_id,
          membership.restaurant_id
        )
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You can only update staff assigned to your branches."
      });
    }

    const name = req.body.name ?? existing.name;
    const phone = req.body.phone ?? existing.phone ?? "";
    const role = req.body.role ?? existing.role;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 150
    ) {
      return res.status(400).json({
        success: false,
        message: "Name is required and must not exceed 150 characters."
      });
    }

    if (
      phone !== null &&
      phone !== undefined &&
      (typeof phone !== "string" || phone.length > 30)
    ) {
      return res.status(400).json({
        success: false,
        message: "Phone must not exceed 30 characters."
      });
    }

    if (!canManageRole(membership.role, role)) {
      return res.status(403).json({
        success: false,
        message: "You cannot assign this staff role."
      });
    }

    let branchIds;

    if (
      req.body.branch_ids !== undefined ||
      req.body.branch_id !== undefined
    ) {
      branchIds = normalizeBranchIds(req.body);

      if (!branchIds) {
        return res.status(400).json({
          success: false,
          message: "Please select one or more valid branches."
        });
      }
    } else {
      branchIds = existingBranches;
    }

    if (!branchIds.length) {
      return res.status(400).json({
        success: false,
        message: "Staff member must have at least one assigned branch."
      });
    }

    const managerBranches =
      membership.role === "manager"
        ? await getAssignedBranches(
            membership.membership_id,
            membership.restaurant_id
          )
        : [];

    if (
      membership.role === "manager" &&
      (
        !hasBranchOverlap(existingBranches, managerBranches) ||
        !branchesWithinManagerAccess(
          membership.role,
          managerBranches,
          branchIds
        )
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You can only manage staff within your assigned branches."
      });
    }

    const branchesValid = await validateBranches(
      membership.restaurant_id,
      branchIds
    );

    if (!branchesValid) {
      return res.status(400).json({
        success: false,
        message: "One or more selected branches are invalid or inactive."
      });
    }

    transaction = new sql.Transaction(pool);
    await transaction.begin();

    await new sql.Request(transaction)
      .input("name", sql.NVarChar(150), name.trim())
      .input("phone", sql.NVarChar(30), phone?.trim() || null)
      .input("userId", sql.BigInt, userId)
      .query(`
        UPDATE users
        SET name = @name,
            phone = @phone
        WHERE id = @userId
      `);

    await new sql.Request(transaction)
      .input("role", sql.NVarChar(50), role)
      .input("branchId", sql.BigInt, branchIds[0])
      .input("membershipId", sql.BigInt, existing.membership_id)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        UPDATE restaurant_memberships
        SET role = @role,
            branch_id = @branchId
        WHERE id = @membershipId
          AND restaurant_id = @restaurantId
      `);

    await new sql.Request(transaction)
      .input("membershipId", sql.BigInt, existing.membership_id)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        DELETE FROM membership_branches
        WHERE membership_id = @membershipId
          AND restaurant_id = @restaurantId
      `);

    for (const branchId of branchIds) {
      await new sql.Request(transaction)
        .input("membershipId", sql.BigInt, existing.membership_id)
        .input("restaurantId", sql.BigInt, membership.restaurant_id)
        .input("branchId", sql.BigInt, branchId)
        .query(`
          INSERT INTO membership_branches (
            membership_id,
            restaurant_id,
            branch_id
          )
          VALUES (
            @membershipId,
            @restaurantId,
            @branchId
          )
        `);
    }

    await transaction.commit();
    transaction = null;

    return res.json({
      success: true,
      message: "Staff member updated successfully.",
      branch_ids: branchIds
    });

  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Update staff rollback error:", rollbackError);
      }
    }

    console.error("Update staff error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update staff member."
    });
  }
};

// ======================================================
// UPDATE STAFF STATUS
// PATCH /api/staff/:id/status
// ======================================================

exports.updateStaffStatus = async (req, res) => {
  try {
    const membership = await getMembership(req);

    if (!membership || !managementRoles.includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to change staff status."
      });
    }

    const userId = validId(req.params.id);
    const { status } = req.body || {};

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid staff ID."
      });
    }

    if (!["active", "suspended"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be active or suspended."
      });
    }

    const pool = await getPool();

    const result = await pool.request()
      .input("userId", sql.BigInt, userId)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        SELECT TOP (1)
          id AS membership_id,
          role
        FROM restaurant_memberships
        WHERE user_id = @userId
          AND restaurant_id = @restaurantId
      `);

    if (!result.recordset.length || result.recordset[0].role === "owner") {
      return res.status(404).json({
        success: false,
        message: "Staff member not found."
      });
    }

    const existing = result.recordset[0];

    if (!canManageRole(membership.role, existing.role)) {
      return res.status(403).json({
        success: false,
        message: "You cannot change this staff member's status."
      });
    }

    if (membership.role === "manager") {
      const existingBranches = await getAssignedBranches(
        existing.membership_id,
        membership.restaurant_id
      );

      const managerBranches = await getAssignedBranches(
        membership.membership_id,
        membership.restaurant_id
      );

      if (!hasBranchOverlap(existingBranches, managerBranches)) {
        return res.status(403).json({
          success: false,
          message: "You can only change staff status within your assigned branches."
        });
      }
    }

    await pool.request()
      .input("status", sql.NVarChar(50), status)
      .input("membershipId", sql.BigInt, existing.membership_id)
      .input("restaurantId", sql.BigInt, membership.restaurant_id)
      .query(`
        UPDATE restaurant_memberships
        SET status = @status
        WHERE id = @membershipId
          AND restaurant_id = @restaurantId
      `);

    return res.json({
      success: true,
      message: `Staff member ${
        status === "active" ? "activated" : "suspended"
      } successfully.`
    });

  } catch (error) {
    console.error("Update staff status error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update staff status."
    });
  }
};
