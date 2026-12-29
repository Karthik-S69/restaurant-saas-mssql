const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const { sql, getPool } = require("../config/sqlServer");
const { sendEmail } = require("../services/emailService");

// ======================================================
// HELPERS
// ======================================================

function createSlug(value) {
  const base = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

// Create JWT with optional selected restaurant membership.
// Create JWT with optional selected restaurant membership and branch.
function createToken(userId, membership = null, selectedBranchId = null) {
  const payload = { userId };

  if (membership) {
    payload.membershipId = membership.membership_id;
    payload.restaurantId = membership.restaurant_id;
    payload.branchId = selectedBranchId ?? membership.branch_id ?? null;
    payload.role = membership.role;
  }

  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });
}
// ======================================================
// LOAD ASSIGNED BRANCHES FOR MEMBERSHIPS
// ======================================================

async function attachMembershipBranches(pool, userId, memberships) {
  if (!memberships || memberships.length === 0) {
    return [];
  }

  const result = await pool.request().input("userId", sql.BigInt, userId)
    .query(`
      SELECT
        rm.id AS membership_id,
        b.id AS branch_id,
        b.branch_code,
        b.branch_name,
        b.city,
        b.state
      FROM restaurant_memberships rm

      LEFT JOIN membership_branches mb
        ON mb.membership_id = rm.id
       AND mb.restaurant_id = rm.restaurant_id

      INNER JOIN branches b
        ON b.restaurant_id = rm.restaurant_id
       AND b.is_active = 1
       AND (
     rm.role IN ('owner', 'admin')
     OR b.id = mb.branch_id
    )

      WHERE rm.user_id = @userId
        AND rm.status = 'active'

      ORDER BY b.branch_name ASC
    `);

  const branchMap = new Map();

  for (const branch of result.recordset) {
    const membershipKey = String(branch.membership_id);

    if (!branchMap.has(membershipKey)) {
      branchMap.set(membershipKey, []);
    }

    branchMap.get(membershipKey).push({
      branch_id: branch.branch_id,
      branch_code: branch.branch_code,
      branch_name: branch.branch_name,
      city: branch.city,
      state: branch.state,
    });
  }

  return memberships.map((membership) => ({
    ...membership,
    branches: branchMap.get(String(membership.membership_id)) || [],
    hasAllBranchAccess: ["owner", "admin"].includes(
      String(membership.role).toLowerCase(),
    ),
  }));
}

function setAuthCookie(res, token) {
  res.cookie("accessToken", token, {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    maxAge: 60 * 60 * 1000,
    path: "/",
  });
}

function clearAuthCookie(res) {
  res.clearCookie("accessToken", {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: "/",
  });
}

async function rollbackSafely(transaction) {
  if (!transaction) return;

  try {
    await transaction.rollback();
  } catch (error) {
    // Transaction may already have been rolled back or committed.
  }
}

// ======================================================
// REGISTER RESTAURANT OWNER
// ======================================================

exports.register = async (req, res) => {
  const { name, email, phone, password, restaurantName } = req.body;

  if (!name || !email || !password || !restaurantName) {
    return res.status(400).json({
      success: false,
      message: "Name, email, password and restaurant name are required.",
    });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({
      success: false,
      message: "Please enter a valid email address.",
    });
  }

  if (password.length < 8) {
    return res.status(400).json({
      success: false,
      message: "Password must contain at least 8 characters.",
    });
  }

  if (name.length > 150 || restaurantName.length > 190) {
    return res.status(400).json({
      success: false,
      message: "Name or restaurant name is too long.",
    });
  }

  let transaction;

  try {
    const pool = await getPool();

    transaction = new sql.Transaction(pool);
    await transaction.begin();

    const request = new sql.Request(transaction);

    const existingUsers = await request.input(
      "email",
      sql.NVarChar(190),
      email.trim().toLowerCase(),
    ).query(`
      SELECT TOP (1) id
      FROM users
      WHERE email = @email
    `);

    if (existingUsers.recordset.length > 0) {
      await rollbackSafely(transaction);
      transaction = null;

      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const userResult = await new sql.Request(transaction)
      .input("name", sql.NVarChar(150), name.trim())
      .input("email", sql.NVarChar(190), email.trim().toLowerCase())
      .input("phone", sql.NVarChar(30), phone ? phone.trim() : null)
      .input("passwordHash", sql.NVarChar(255), passwordHash).query(`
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

    const slug = createSlug(restaurantName);

    const restaurantResult = await new sql.Request(transaction)
      .input("legalName", sql.NVarChar(190), restaurantName.trim())
      .input("displayName", sql.NVarChar(150), restaurantName.trim())
      .input("slug", sql.NVarChar(190), slug)
      .input("email", sql.NVarChar(190), email.trim().toLowerCase())
      .input("phone", sql.NVarChar(30), phone ? phone.trim() : null).query(`
        INSERT INTO restaurants (
          legal_name,
          display_name,
          slug,
          email,
          phone
        )
        OUTPUT INSERTED.id
        VALUES (
          @legalName,
          @displayName,
          @slug,
          @email,
          @phone
        )
      `);

    const restaurantId = restaurantResult.recordset[0].id;

    // Create Owner membership and return its ID.
    const membershipResult = await new sql.Request(transaction)
      .input("restaurantId", sql.BigInt, restaurantId)
      .input("userId", sql.BigInt, userId).query(`
        INSERT INTO restaurant_memberships (
          restaurant_id,
          user_id,
          role,
          status
        )
        OUTPUT INSERTED.id AS membership_id
        VALUES (
          @restaurantId,
          @userId,
          'owner',
          'active'
        )
      `);

    const ownerMembership = {
      membership_id: membershipResult.recordset[0].membership_id,
      restaurant_id: restaurantId,
      role: "owner",
      branch_id: null,
      restaurant_name: restaurantName.trim(),
      restaurant_slug: slug,
      branches: [],
      hasAllBranchAccess: true,
    };

    await transaction.commit();
    transaction = null;

    // Automatically select the newly registered restaurant.
    const token = createToken(userId, ownerMembership);
    setAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      message: "Restaurant registered successfully.",
      user: {
        id: userId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
      },
      restaurant: {
        id: restaurantId,
        name: restaurantName.trim(),
        slug,
      },
      activeMembership: ownerMembership,
    });
  } catch (error) {
    await rollbackSafely(transaction);

    console.error("Registration error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to register restaurant. Please try again.",
    });
  }
};

// ======================================================
// LOGIN
// Authenticate user and return assigned memberships.
// ======================================================

exports.login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: "Email and password are required.",
    });
  }

  try {
    const pool = await getPool();

    const userResult = await pool
      .request()
      .input("email", sql.NVarChar(190), email.trim().toLowerCase()).query(`
        SELECT TOP (1)
          id,
          name,
          email,
          password_hash,
          is_active
        FROM users
        WHERE email = @email
      `);

    if (userResult.recordset.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const user = userResult.recordset[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: "This account is inactive.",
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    // IMPORTANT: Return membership_id for every restaurant.
    const membershipResult = await pool
      .request()
      .input("userId", sql.BigInt, user.id).query(`
        SELECT
          rm.id AS membership_id,
          rm.restaurant_id,
          rm.role,
          rm.branch_id,
          r.display_name AS restaurant_name,
          r.slug AS restaurant_slug
        FROM restaurant_memberships rm
        INNER JOIN restaurants r
          ON r.id = rm.restaurant_id
        WHERE rm.user_id = @userId
          AND rm.status = 'active'
          AND r.status IN ('trial', 'active')
        ORDER BY rm.id ASC
      `);

    const memberships = await attachMembershipBranches(
      pool,
      user.id,
      membershipResult.recordset,
    );

    if (memberships.length === 0) {
      return res.status(403).json({
        success: false,
        message: "No active restaurant access is assigned to this account.",
      });
    }

    // Authenticate first. Membership is selected separately.
    const token = createToken(user.id);
    setAuthCookie(res, token);

    return res.json({
      success: true,
      message: "Login successful.",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
      memberships,
    });
  } catch (error) {
    console.error("Login error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to log in. Please try again.",
    });
  }
};

// ======================================================
// SELECT RESTAURANT / ROLE AFTER LOGIN
// Verify membership belongs to the logged-in user.
// ======================================================

exports.selectMembership = async (req, res) => {
  const { membershipId } = req.body;

  if (!membershipId || !/^\d+$/.test(String(membershipId))) {
    return res.status(400).json({
      success: false,
      message: "A valid membership selection is required.",
    });
  }

  try {
    const pool = await getPool();

    const result = await pool
      .request()
      .input("membershipId", sql.BigInt, membershipId)
      .input("userId", sql.BigInt, req.user.userId).query(`
        SELECT
          rm.id AS membership_id,
          rm.restaurant_id,
          rm.user_id,
          rm.role,
          rm.branch_id,
          r.display_name AS restaurant_name,
          r.slug AS restaurant_slug
        FROM restaurant_memberships rm
        INNER JOIN restaurants r
          ON r.id = rm.restaurant_id
        INNER JOIN users u
          ON u.id = rm.user_id
        WHERE rm.id = @membershipId
          AND rm.user_id = @userId
          AND rm.status = 'active'
          AND u.is_active = 1
          AND r.status IN ('trial', 'active')
      `);

    if (result.recordset.length === 0) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this restaurant workspace.",
      });
    }

    const membership = result.recordset[0];

    const [membershipWithBranches] = await attachMembershipBranches(
      pool,
      req.user.userId,
      [membership],
    );

    // Issue a new JWT containing verified membership context.
    const token = createToken(req.user.userId, membership);
    setAuthCookie(res, token);

    return res.json({
      success: true,
      message: "Workspace selected successfully.",
      activeMembership: membershipWithBranches,
    });
  } catch (error) {
    console.error("Membership selection error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to select workspace. Please try again.",
    });
  }
};

// ======================================================
// CURRENT LOGGED-IN USER
// Restore active membership after page refresh.
// ======================================================
// ======================================================
// SELECT ACTIVE BRANCH
// Validate access before updating the authenticated JWT.
// ======================================================

exports.selectBranch = async (req, res) => {
  const { branchId } = req.body;

  if (
    branchId === undefined ||
    branchId === null ||
    !/^\d+$/.test(String(branchId)) ||
    !Number.isSafeInteger(Number(branchId)) ||
    Number(branchId) <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid branch selection is required.",
    });
  }

  if (!req.user.membershipId || !req.user.restaurantId) {
    return res.status(403).json({
      success: false,
      message: "Please select a restaurant membership first.",
    });
  }

  try {
    const pool = await getPool();

    // Verify that this membership belongs to the logged-in user.
    const membershipResult = await pool
      .request()
      .input("membershipId", sql.BigInt, req.user.membershipId)
      .input("userId", sql.BigInt, req.user.userId)
      .input("restaurantId", sql.BigInt, req.user.restaurantId).query(`
        SELECT
          rm.id AS membership_id,
          rm.restaurant_id,
          rm.user_id,
          rm.role,
          rm.branch_id
        FROM restaurant_memberships rm
        INNER JOIN users u
          ON u.id = rm.user_id
        INNER JOIN restaurants r
          ON r.id = rm.restaurant_id
        WHERE rm.id = @membershipId
          AND rm.user_id = @userId
          AND rm.restaurant_id = @restaurantId
          AND rm.status = 'active'
          AND u.is_active = 1
          AND r.status IN ('trial', 'active')
      `);

    if (membershipResult.recordset.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Your restaurant membership is no longer active.",
      });
    }

    const membership = membershipResult.recordset[0];

    // Verify that the branch is active and belongs to this restaurant.
    const branchResult = await pool
      .request()
      .input("branchId", sql.BigInt, Number(branchId))
      .input("restaurantId", sql.BigInt, membership.restaurant_id).query(`
        SELECT
          id AS branch_id,
          branch_code,
          branch_name,
          city,
          state
        FROM branches
        WHERE id = @branchId
          AND restaurant_id = @restaurantId
          AND is_active = 1
      `);

    if (branchResult.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Branch not found or inactive.",
      });
    }

    const normalizedRole = String(membership.role).toLowerCase();
    const hasAllBranchAccess = ["owner", "admin"].includes(normalizedRole);

    // Non-owner/admin users must have an explicit branch assignment.
    if (!hasAllBranchAccess) {
      const assignmentResult = await pool
        .request()
        .input("membershipId", sql.BigInt, membership.membership_id)
        .input("branchId", sql.BigInt, Number(branchId))
        .input("restaurantId", sql.BigInt, membership.restaurant_id).query(`
          SELECT TOP (1) 1 AS assigned
          FROM membership_branches
          WHERE membership_id = @membershipId
            AND branch_id = @branchId
            AND restaurant_id = @restaurantId
        `);

      if (assignmentResult.recordset.length === 0) {
        return res.status(403).json({
          success: false,
          message: "You are not assigned to this branch.",
        });
      }
    }

    const selectedBranch = branchResult.recordset[0];

    // Issue a new JWT with the validated branch context.
    const token = createToken(
      req.user.userId,
      membership,
      selectedBranch.branch_id,
    );

    setAuthCookie(res, token);

    return res.json({
      success: true,
      message: "Branch selected successfully.",
      activeBranch: selectedBranch,
    });
  } catch (error) {
    console.error("Branch selection error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to select branch. Please try again.",
    });
  }
};
exports.me = async (req, res) => {
  try {
    const pool = await getPool();

    const userResult = await pool
      .request()
      .input("userId", sql.BigInt, req.user.userId).query(`
        SELECT
          id,
          name,
          email,
          phone
        FROM users
        WHERE id = @userId
      `);

    if (userResult.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    const membershipResult = await pool
      .request()
      .input("userId", sql.BigInt, req.user.userId).query(`
        SELECT
          rm.id AS membership_id,
          rm.restaurant_id,
          rm.role,
          rm.branch_id,
          r.display_name AS restaurant_name,
          r.slug AS restaurant_slug
        FROM restaurant_memberships rm
        INNER JOIN restaurants r
          ON r.id = rm.restaurant_id
        WHERE rm.user_id = @userId
          AND rm.status = 'active'
          AND r.status IN ('trial', 'active')
        ORDER BY rm.id ASC
      `);

    const memberships = await attachMembershipBranches(
      pool,
      req.user.userId,
      membershipResult.recordset,
    );
    // Restore the membership stored in the JWT.
    const activeMembership = req.user.membershipId
      ? memberships.find(
          (membership) =>
            String(membership.membership_id) === String(req.user.membershipId),
        ) || null
      : null;

    const activeBranch =
      activeMembership?.branches?.find(
        (branch) => String(branch.branch_id) === String(req.user.branchId),
      ) || null;

    return res.json({
      success: true,
      user: userResult.recordset[0],
      memberships,
      activeMembership,
      activeBranch,
    });
  } catch (error) {
    console.error("User lookup error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve account.",
    });
  }
};

// ======================================================
// LOGOUT
// ======================================================

exports.logout = (req, res) => {
  clearAuthCookie(res);

  return res.json({
    success: true,
    message: "Logged out successfully.",
  });
};

// ======================================================
// SEND PASSWORD RESET OTP
// ======================================================

exports.checkResetEmail = async (req, res) => {
  const { email } = req.body;

  if (!email || !email.trim()) {
    return res.status(400).json({
      success: false,
      message: "Email address is required.",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const pool = await getPool();

    const userResult = await pool
      .request()
      .input("email", sql.NVarChar(190), normalizedEmail).query(`
        SELECT TOP (1)
          id,
          email,
          name
        FROM users
        WHERE email = @email
          AND is_active = 1
      `);

    if (userResult.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: "This email is not registered.",
      });
    }

    const user = userResult.recordset[0];

    const otp = crypto.randomInt(100000, 1000000).toString();

    const otpHash = crypto.createHash("sha256").update(otp).digest("hex");

    await pool.request().input("userId", sql.BigInt, user.id).query(`
        DELETE FROM password_reset_otps
        WHERE user_id = @userId
      `);

    const insertResult = await pool
      .request()
      .input("userId", sql.BigInt, user.id)
      .input("email", sql.NVarChar(190), user.email)
      .input("otpHash", sql.NVarChar(255), otpHash).query(`
        INSERT INTO password_reset_otps (
          user_id,
          email,
          otp_hash,
          expires_at,
          attempts
        )
        OUTPUT INSERTED.id
        VALUES (
          @userId,
          @email,
          @otpHash,
          DATEADD(MINUTE, 10, SYSDATETIME()),
          0
        )
      `);

    const otpId = insertResult.recordset[0].id;

    try {
      await sendEmail({
        to: user.email,
        subject: "Restaurant SaaS - Password Reset OTP",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="color: #16a34a;">Restaurant SaaS</h2>
            <p>Hello ${user.name || "User"},</p>
            <p>You requested to reset your password.</p>
            <p>Your verification code is:</p>
            <div style="font-size: 32px; font-weight: bold; letter-spacing: 8px; padding: 16px 0; color: #111827;">
              ${otp}
            </div>
            <p>This OTP expires in <strong>10 minutes</strong>.</p>
            <p>If you did not request this password reset, please ignore this email.</p>
            <hr />
            <p style="font-size: 12px; color: #6b7280;">
              This is an automated email. Please do not reply.
            </p>
          </div>
        `,
      });
    } catch (emailError) {
      await pool.request().input("otpId", sql.Int, otpId).query(`
          DELETE FROM password_reset_otps
          WHERE id = @otpId
        `);

      throw emailError;
    }

    return res.status(200).json({
      success: true,
      message: "OTP sent successfully to your registered email.",
    });
  } catch (error) {
    console.error("Password reset OTP error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to send OTP. Please try again later.",
    });
  }
};

// ======================================================
// VERIFY PASSWORD RESET OTP
// ======================================================

exports.verifyResetOTP = async (req, res) => {
  const { email, otp } = req.body;

  if (!email || !otp) {
    return res.status(400).json({
      success: false,
      message: "Email and OTP are required.",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedOTP = String(otp).trim();

  if (!/^\d{6}$/.test(normalizedOTP)) {
    return res.status(400).json({
      success: false,
      message: "Please enter a valid 6-digit OTP.",
    });
  }

  try {
    const pool = await getPool();

    const result = await pool
      .request()
      .input("email", sql.NVarChar(190), normalizedEmail).query(`
        SELECT TOP (1)
          id,
          user_id,
          otp_hash,
          expires_at,
          attempts,
          verified_at
        FROM password_reset_otps
        WHERE email = @email
        ORDER BY created_at DESC, id DESC
      `);

    if (result.recordset.length === 0) {
      return res.status(400).json({
        success: false,
        message: "OTP not found. Please request a new OTP.",
      });
    }

    const resetRecord = result.recordset[0];

    if (resetRecord.verified_at) {
      return res.status(400).json({
        success: false,
        message: "OTP has already been verified.",
      });
    }

    if (resetRecord.attempts >= 5) {
      return res.status(429).json({
        success: false,
        message: "Too many incorrect attempts. Please request a new OTP.",
      });
    }

    if (new Date(resetRecord.expires_at) <= new Date()) {
      await pool.request().input("otpId", sql.Int, resetRecord.id).query(`
          DELETE FROM password_reset_otps
          WHERE id = @otpId
        `);

      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new OTP.",
      });
    }

    const submittedHash = crypto
      .createHash("sha256")
      .update(normalizedOTP)
      .digest("hex");

    const submittedBuffer = Buffer.from(submittedHash, "hex");
    const storedBuffer = Buffer.from(resetRecord.otp_hash, "hex");

    const isMatch =
      submittedBuffer.length === storedBuffer.length &&
      crypto.timingSafeEqual(submittedBuffer, storedBuffer);

    if (!isMatch) {
      await pool.request().input("otpId", sql.Int, resetRecord.id).query(`
          UPDATE password_reset_otps
          SET attempts = attempts + 1
          WHERE id = @otpId
        `);

      return res.status(400).json({
        success: false,
        message: "Incorrect OTP. Please try again.",
      });
    }

    await pool.request().input("otpId", sql.Int, resetRecord.id).query(`
        UPDATE password_reset_otps
        SET verified_at = SYSDATETIME()
        WHERE id = @otpId
      `);

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully.",
    });
  } catch (error) {
    console.error("OTP verification error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to verify OTP. Please try again.",
    });
  }
};

// ======================================================
// RESET PASSWORD
// ======================================================

exports.resetPassword = async (req, res) => {
  const { email, otp, newPassword } = req.body;

  if (!email || !otp || !newPassword) {
    return res.status(400).json({
      success: false,
      message: "Email, OTP and new password are required.",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedOTP = String(otp).trim();

  if (!/^\d{6}$/.test(normalizedOTP)) {
    return res.status(400).json({
      success: false,
      message: "Invalid OTP format.",
    });
  }

  if (typeof newPassword !== "string" || newPassword.length < 8) {
    return res.status(400).json({
      success: false,
      message: "Password must contain at least 8 characters.",
    });
  }

  let transaction;

  try {
    const pool = await getPool();

    transaction = new sql.Transaction(pool);
    await transaction.begin();

    const result = await new sql.Request(transaction).input(
      "email",
      sql.NVarChar(190),
      normalizedEmail,
    ).query(`
        SELECT TOP (1)
          id,
          user_id,
          otp_hash,
          expires_at,
          attempts,
          verified_at
        FROM password_reset_otps WITH (UPDLOCK, ROWLOCK)
        WHERE email = @email
        ORDER BY created_at DESC, id DESC
      `);

    if (result.recordset.length === 0) {
      await rollbackSafely(transaction);
      transaction = null;

      return res.status(400).json({
        success: false,
        message: "Password reset session not found. Request a new OTP.",
      });
    }

    const resetRecord = result.recordset[0];

    if (!resetRecord.verified_at) {
      await rollbackSafely(transaction);
      transaction = null;

      return res.status(403).json({
        success: false,
        message: "Please verify your OTP before resetting your password.",
      });
    }

    if (new Date(resetRecord.expires_at) <= new Date()) {
      await new sql.Request(transaction).input("otpId", sql.Int, resetRecord.id)
        .query(`
          DELETE FROM password_reset_otps
          WHERE id = @otpId
        `);

      await transaction.commit();
      transaction = null;

      return res.status(400).json({
        success: false,
        message: "OTP has expired. Please request a new OTP.",
      });
    }

    const submittedHash = crypto
      .createHash("sha256")
      .update(normalizedOTP)
      .digest("hex");

    const submittedBuffer = Buffer.from(submittedHash, "hex");
    const storedBuffer = Buffer.from(resetRecord.otp_hash, "hex");

    const isMatch =
      submittedBuffer.length === storedBuffer.length &&
      crypto.timingSafeEqual(submittedBuffer, storedBuffer);

    if (!isMatch) {
      await rollbackSafely(transaction);
      transaction = null;

      return res.status(400).json({
        success: false,
        message: "OTP verification failed. Please verify again.",
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    const updateResult = await new sql.Request(transaction)
      .input("passwordHash", sql.NVarChar(255), passwordHash)
      .input("userId", sql.BigInt, resetRecord.user_id).query(`
        UPDATE users
        SET
          password_hash = @passwordHash,
          updated_at = SYSDATETIME()
        WHERE id = @userId
          AND is_active = 1
      `);

    if (updateResult.rowsAffected[0] === 0) {
      await rollbackSafely(transaction);
      transaction = null;

      return res.status(400).json({
        success: false,
        message: "Unable to reset password for this account.",
      });
    }

    await new sql.Request(transaction).input("otpId", sql.Int, resetRecord.id)
      .query(`
        DELETE FROM password_reset_otps
        WHERE id = @otpId
      `);

    await transaction.commit();
    transaction = null;

    return res.status(200).json({
      success: true,
      message: "Password reset successfully. You can now log in.",
    });
  } catch (error) {
    await rollbackSafely(transaction);

    console.error("Password reset error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to reset password. Please try again.",
    });
  }
};
