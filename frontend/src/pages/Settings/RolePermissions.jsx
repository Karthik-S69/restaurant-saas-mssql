import { useEffect, useMemo, useState } from "react";
import {
  ShieldCheck,
  Save,
  RotateCcw,
  ChevronDown,
  Check,
  Lock,
  LoaderCircle,
} from "lucide-react";
import api from "../../services/api";
import "./RolePermissions.css";

const ROLE_LABELS = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  cashier: "Cashier",
  captain: "Captain",
  kitchen: "Kitchen",
};

const MODULE_LABELS = {
  dashboard: "Dashboard",
  pos: "POS Billing",
  orders: "Orders",
  kitchen: "Kitchen Display",
  analytics: "Branch Analytics",
  menu: "Menu Management",
  tables: "Table Management",
  customers: "Customers",
  inventory: "Inventory",
  purchases: "Purchases",
  suppliers: "Suppliers",
  recipes: "Recipes",
  finance: "Finance & Accounts",
  reports: "Reports",
  staff: "Staff Management",
  branches: "Branches",
  branch_settings: "Branch Settings",
  restaurant_settings: "Restaurant Settings",
  notifications: "Notifications",
  branch_analysis: "Branch Analysis",
  finance: "Finance",
  analytics: "Analytics",
};

export default function RolePermissions() {
  const [roles, setRoles] = useState([]);
  const [editableRoles, setEditableRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [matrix, setMatrix] = useState({});
  const [selectedRole, setSelectedRole] = useState("admin");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [dirty, setDirty] = useState(false);

  const canEdit = editableRoles.includes(selectedRole);

  const loadPermissions = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await api.get("/permissions");
      const data = response.data;

      if (!data.success) {
        throw new Error(data.message || "Unable to load permissions.");
      }

      setRoles(data.roles || []);
      setEditableRoles(data.editableRoles || []);
      setPermissions(data.permissions || []);
      setMatrix(data.matrix || {});

      const firstEditableRole = (data.editableRoles || [])[0];

      setSelectedRole((currentRole) => {
        if (data.roles?.includes(currentRole)) {
          return currentRole;
        }

        return firstEditableRole || data.roles?.[0] || "owner";
      });

      setDirty(false);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to load role permissions.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPermissions();
  }, []);

  const groupedPermissions = useMemo(() => {
    return permissions.reduce((groups, permission) => {
      const module = permission.module || "other";

      if (!groups[module]) {
        groups[module] = [];
      }

      groups[module].push(permission);
      return groups;
    }, {});
  }, [permissions]);

  const selectedPermissions = matrix[selectedRole] || {};

  const updatePermission = (permissionKey, isAllowed) => {
    if (!canEdit) return;

    setMatrix((previous) => ({
      ...previous,
      [selectedRole]: {
        ...(previous[selectedRole] || {}),
        [permissionKey]: isAllowed,
      },
    }));

    setDirty(true);
    setSuccess("");
  };

  const isModuleEnabled = (modulePermissions) => {
    return modulePermissions.every(
      (permission) => selectedPermissions[permission.permission_key] === true,
    );
  };

  const isModulePartiallyEnabled = (modulePermissions) => {
    const enabledCount = modulePermissions.filter(
      (permission) => selectedPermissions[permission.permission_key] === true,
    ).length;

    return enabledCount > 0 && enabledCount < modulePermissions.length;
  };

  const toggleModule = (modulePermissions) => {
    if (!canEdit) return;

    const shouldEnable = !isModuleEnabled(modulePermissions);

    setMatrix((previous) => {
      const updatedRole = { ...(previous[selectedRole] || {}) };

      modulePermissions.forEach((permission) => {
        updatedRole[permission.permission_key] = shouldEnable;
      });

      return {
        ...previous,
        [selectedRole]: updatedRole,
      };
    });

    setDirty(true);
    setSuccess("");
  };

  const savePermissions = async () => {
    if (!canEdit || saving || !dirty) return;

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      const permissionPayload = permissions.map((permission) => ({
        permissionKey: permission.permission_key,
        isAllowed: selectedPermissions[permission.permission_key] === true,
      }));

      const response = await api.put("/permissions/role", {
        role: selectedRole,
        permissions: permissionPayload,
      });

      if (!response.data.success) {
        throw new Error(response.data.message || "Save failed.");
      }

      setDirty(false);
      setSuccess(response.data.message || "Permissions saved successfully.");

      // Reload the saved matrix from the server.
      await loadPermissions();
      setSuccess(response.data.message || "Permissions saved successfully.");
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to save permissions.",
      );
    } finally {
      setSaving(false);
    }
  };

  const resetChanges = () => {
    if (!dirty) return;
    loadPermissions();
  };

  if (loading) {
    return (
      <div className="permissions-loading">
        <LoaderCircle className="permissions-spinner" size={28} />
        <p>Loading role permissions...</p>
      </div>
    );
  }

  return (
    <div className="role-permissions-page">
      <div className="permissions-heading">
        <div>
          <div className="permissions-eyebrow">
            <ShieldCheck size={15} />
            ACCESS CONTROL
          </div>

          <h1>Role & Permissions</h1>

          <p>Manage what each restaurant role can view and perform.</p>
        </div>

        <div className="permissions-heading-icon">
          <ShieldCheck size={27} />
        </div>
      </div>

      {error && (
        <div className="permissions-alert permissions-alert-error">{error}</div>
      )}

      {success && (
        <div className="permissions-alert permissions-alert-success">
          <Check size={17} />
          {success}
        </div>
      )}

      <section className="permissions-role-panel">
        <div className="permissions-role-select">
          <label htmlFor="permission-role">Select Role</label>

          <div className="permissions-select-wrapper">
            <select
              id="permission-role"
              value={selectedRole}
              onChange={(event) => {
                setSelectedRole(event.target.value);
                setError("");
                setSuccess("");
                setDirty(false);
              }}
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role] || role}
                </option>
              ))}
            </select>

            <ChevronDown size={17} />
          </div>
        </div>

        <div className="permissions-role-description">
          <div className="permissions-role-icon">
            <ShieldCheck size={21} />
          </div>

          <div>
            <strong>{ROLE_LABELS[selectedRole] || selectedRole}</strong>

            <span>
              {selectedRole === "owner"
                ? "Owner has full access to all active permissions."
                : canEdit
                  ? "You can customize the permissions for this role."
                  : "You cannot edit this role's permissions."}
            </span>
          </div>

          {selectedRole === "owner" && (
            <span className="permissions-protected">
              <Lock size={13} />
              Protected
            </span>
          )}
        </div>
      </section>

      <div className="permissions-summary">
        <div>
          <strong>{permissions.length}</strong>
          <span>Total permissions</span>
        </div>

        <div>
          <strong>
            {
              permissions.filter(
                (permission) =>
                  selectedPermissions[permission.permission_key] === true,
              ).length
            }
          </strong>
          <span>Enabled permissions</span>
        </div>

        <div>
          <strong>{Object.keys(groupedPermissions).length}</strong>
          <span>Modules</span>
        </div>
      </div>

      <div className="permissions-section-heading">
        <div>
          <h2>Module Permissions</h2>
          <p>Enable or disable individual actions for this role.</p>
        </div>

        <span className="permissions-role-count">
          {permissions.length} permissions
        </span>
      </div>

      <div className="permissions-modules">
        {Object.entries(groupedPermissions).map(
          ([module, modulePermissions]) => {
            const enabled = isModuleEnabled(modulePermissions);
            const partiallyEnabled =
              isModulePartiallyEnabled(modulePermissions);

            return (
              <section className="permission-module" key={module}>
                <div className="permission-module-header">
                  <div>
                    <h3>
                      {MODULE_LABELS[module] || module.replaceAll("_", " ")}
                    </h3>

                    <span>
                      {
                        modulePermissions.filter(
                          (permission) =>
                            selectedPermissions[permission.permission_key] ===
                            true,
                        ).length
                      }{" "}
                      of {modulePermissions.length} enabled
                    </span>
                  </div>

                  <label
                    className={`permission-switch ${
                      !canEdit ? "permission-switch-disabled" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      ref={(element) => {
                        if (element) {
                          element.indeterminate = partiallyEnabled;
                        }
                      }}
                      disabled={!canEdit}
                      onChange={() => toggleModule(modulePermissions)}
                    />

                    <span className="permission-switch-track" />
                  </label>
                </div>

                <div className="permission-items">
                  {modulePermissions.map((permission) => {
                    const checked =
                      selectedPermissions[permission.permission_key] === true;

                    return (
                      <div
                        className="permission-item"
                        key={permission.permission_key}
                      >
                        <div className="permission-item-info">
                          <strong>{permission.display_name}</strong>

                          <span>
                            {permission.description ||
                              permission.permission_key}
                          </span>
                        </div>

                        <label
                          className={`permission-switch ${
                            !canEdit ? "permission-switch-disabled" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!canEdit}
                            onChange={(event) =>
                              updatePermission(
                                permission.permission_key,
                                event.target.checked,
                              )
                            }
                          />

                          <span className="permission-switch-track" />
                        </label>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          },
        )}
      </div>

      <div className="permissions-save-bar">
        <div className="permissions-save-status">
          {dirty ? (
            <span className="permissions-unsaved">
              You have unsaved changes.
            </span>
          ) : (
            <span>All changes are saved.</span>
          )}
        </div>

        <div className="permissions-save-actions">
          <button
            type="button"
            className="permissions-reset-button"
            onClick={resetChanges}
            disabled={!dirty || saving}
          >
            <RotateCcw size={16} />
            Discard
          </button>

          <button
            type="button"
            className="permissions-save-button"
            onClick={savePermissions}
            disabled={!canEdit || !dirty || saving}
          >
            {saving ? (
              <LoaderCircle size={17} className="permissions-spinner" />
            ) : (
              <Save size={17} />
            )}

            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
