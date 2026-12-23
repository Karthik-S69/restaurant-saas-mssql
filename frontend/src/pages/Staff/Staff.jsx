
import { useEffect, useState } from "react";
import {
  UserRound,
  Users,
  UserPlus,
  Search,
  Pencil,
  Power,
  X,
  RefreshCw,
  ShieldCheck,
  BriefcaseBusiness,
  Phone,
  Mail,
  MapPin,
  Building2,
  Check
} from "lucide-react";
import api from "../../services/api";
import "./Staff.css";

const emptyForm = {
  name: "",
  email: "",
  phone: "",
  password: "",
  role: "cashier",
  branch_ids: []
};

function Staff() {
  const [staff, setStaff] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadData = async () => {
    try {
      setLoading(true);
      setError("");

      const [staffResponse, branchResponse] = await Promise.all([
        api.get("/staff"),
        api.get("/branches")
      ]);

      setStaff(staffResponse.data.staff || []);
      setBranches(branchResponse.data.branches || []);
    } catch (err) {
      console.error("Staff loading error:", err);
      setError(
        err.response?.data?.message ||
        "Unable to load staff information."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const activeBranches = branches.filter(
    (branch) =>
      branch.is_active === true ||
      Number(branch.is_active) === 1
  );

  const activeStaff = staff.filter(
    (member) => member.status === "active"
  ).length;

  const suspendedStaff = staff.filter(
    (member) => member.status === "suspended"
  ).length;

  const getMemberBranches = (member) => {
    if (Array.isArray(member.branches) && member.branches.length) {
      return member.branches;
    }

    if (member.branch_id) {
      const branch = branches.find(
        (item) => String(item.id) === String(member.branch_id)
      );

      return branch ? [{
        branch_id: String(branch.id),
        branch_code: branch.branch_code,
        branch_name: branch.branch_name,
        city: branch.city,
        state: branch.state
      }] : [];
    }

    return [];
  };

  const filteredStaff = staff.filter((member) => {
    const searchText = search.toLowerCase();
    const memberBranches = getMemberBranches(member);

    const branchText = memberBranches
      .map((branch) =>
        `${branch.branch_name || ""} ${branch.branch_code || ""}`
      )
      .join(" ")
      .toLowerCase();

    const matchesSearch =
      (member.name || "").toLowerCase().includes(searchText) ||
      (member.email || "").toLowerCase().includes(searchText) ||
      (member.phone || "").toLowerCase().includes(searchText) ||
      branchText.includes(searchText);

    const matchesRole =
      roleFilter === "all" || member.role === roleFilter;

    const matchesStatus =
      statusFilter === "all" || member.status === statusFilter;

    return matchesSearch && matchesRole && matchesStatus;
  });

  const openAddModal = () => {
    setEditingStaff(null);
    setForm({
      ...emptyForm,
      branch_ids: []
    });
    setMessage("");
    setError("");
    setModalOpen(true);
  };

  const openEditModal = (member) => {
    const assignedBranches = getMemberBranches(member);

    setEditingStaff(member);
    setForm({
      name: member.name || "",
      email: member.email || "",
      phone: member.phone || "",
      password: "",
      role: member.role || "cashier",
      branch_ids: assignedBranches.map((branch) =>
        String(branch.branch_id)
      )
    });

    setMessage("");
    setError("");
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;

    setModalOpen(false);
    setEditingStaff(null);
    setForm(emptyForm);
    setError("");
  };

  const handleChange = (e) => {
    const { name, value } = e.target;

    setForm((previous) => ({
      ...previous,
      [name]: value
    }));
  };

  const toggleBranch = (branchId) => {
    const id = String(branchId);

    setForm((previous) => {
      const alreadySelected = previous.branch_ids.includes(id);

      return {
        ...previous,
        branch_ids: alreadySelected
          ? previous.branch_ids.filter((item) => item !== id)
          : [...previous.branch_ids, id]
      };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (form.branch_ids.length === 0) {
      setError("Please select at least one branch.");
      return;
    }

    try {
      setSaving(true);
      setError("");

      const selectedBranchIds = form.branch_ids.map(Number);

      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        role: form.role,
        branch_ids: selectedBranchIds,

        // Keep the first branch for compatibility
        // with existing single-branch backend logic.
        branch_id: selectedBranchIds[0]
      };

      if (!editingStaff) {
        payload.password = form.password;
        await api.post("/staff", payload);
      } else {
        await api.put(
          `/staff/${editingStaff.user_id}`,
          payload
        );
      }

      setModalOpen(false);
      setEditingStaff(null);
      setForm(emptyForm);

      setMessage(
        editingStaff
          ? "Staff details updated successfully."
          : "Staff member added successfully."
      );

      await loadData();
    } catch (err) {
      console.error("Staff save error:", err);
      setError(
        err.response?.data?.message ||
        "Unable to save staff information."
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (member) => {
    const newStatus =
      member.status === "active" ? "suspended" : "active";

    const confirmed = window.confirm(
      `Are you sure you want to ${
        newStatus === "active" ? "activate" : "suspend"
      } ${member.name}?`
    );

    if (!confirmed) return;

    try {
      setError("");
      setMessage("");

      await api.patch(
        `/staff/${member.user_id}/status`,
        { status: newStatus }
      );

      setMessage(
        `${member.name} has been ${
          newStatus === "active" ? "activated" : "suspended"
        }.`
      );

      await loadData();
    } catch (err) {
      console.error("Staff status error:", err);
      setError(
        err.response?.data?.message ||
        "Unable to update staff status."
      );
    }
  };

  const getRoleLabel = (role) => {
    const labels = {
      manager: "Manager",
      cashier: "Cashier",
      captain: "Captain",
      kitchen: "Kitchen Staff",
      staff: "General Staff"
    };

    return labels[role] || role;
  };

  if (loading) {
    return (
      <div className="staff-loading">
        <RefreshCw size={28} className="staff-spinner" />
        <p>Loading staff management...</p>
      </div>
    );
  }

  return (
    <div className="staff-page">
      <div className="staff-heading">
        <div>
          <p className="staff-eyebrow">RESTAURANT WORKSPACE</p>
          <h1>Staff Management</h1>
          <p className="staff-subtitle">
            Manage your restaurant team, roles and branch assignments.
          </p>
        </div>

        <button
          className="staff-primary-button"
          onClick={openAddModal}
        >
          <UserPlus size={18} />
          Add Staff Member
        </button>
      </div>

      {message && (
        <div className="staff-alert staff-alert-success">
          {message}
          <button
            onClick={() => setMessage("")}
            aria-label="Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {error && !modalOpen && (
        <div className="staff-alert staff-alert-error">
          {error}
          <button
            onClick={() => setError("")}
            aria-label="Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <section className="staff-stats">
        <article className="staff-stat-card">
          <div className="staff-stat-icon staff-icon-blue">
            <Users size={22} />
          </div>
          <div>
            <span>Total Staff</span>
            <h2>{staff.length}</h2>
            <p>Registered team members</p>
          </div>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-icon staff-icon-green">
            <ShieldCheck size={22} />
          </div>
          <div>
            <span>Active Staff</span>
            <h2>{activeStaff}</h2>
            <p>Currently active members</p>
          </div>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-icon staff-icon-orange">
            <Power size={22} />
          </div>
          <div>
            <span>Suspended Staff</span>
            <h2>{suspendedStaff}</h2>
            <p>Temporarily suspended</p>
          </div>
        </article>

        <article className="staff-stat-card">
          <div className="staff-stat-icon staff-icon-purple">
            <BriefcaseBusiness size={22} />
          </div>
          <div>
            <span>Branches</span>
            <h2>{branches.length}</h2>
            <p>Available branches</p>
          </div>
        </article>
      </section>

      <section className="staff-panel">
        <div className="staff-toolbar">
          <div>
            <h3>Team Members</h3>
            <p>View and manage your restaurant employees.</p>
          </div>

          <button
            className="staff-refresh-button"
            onClick={loadData}
            title="Refresh staff"
          >
            <RefreshCw size={17} />
          </button>
        </div>

        <div className="staff-filters">
          <div className="staff-search">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search name, email, phone or branch..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="all">All Roles</option>
            <option value="manager">Manager</option>
            <option value="cashier">Cashier</option>
            <option value="captain">Captain</option>
            <option value="kitchen">Kitchen Staff</option>
            <option value="staff">General Staff</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>

        <div className="staff-table-wrapper">
          <table className="staff-table">
            <thead>
              <tr>
                <th>EMPLOYEE</th>
                <th>CONTACT</th>
                <th>ROLE</th>
                <th>ASSIGNED BRANCHES</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>

            <tbody>
              {filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan="6">
                    <div className="staff-empty">
                      <UserRound size={36} />
                      <strong>No staff members found</strong>
                      <p>
                        {staff.length === 0
                          ? "Add your first employee to get started."
                          : "Try changing your search or filters."}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredStaff.map((member) => {
                  const memberBranches = getMemberBranches(member);

                  return (
                    <tr key={member.user_id}>
                      <td>
                        <div className="staff-employee">
                          <div className="staff-avatar">
                            {(member.name || "U")
                              .charAt(0)
                              .toUpperCase()}
                          </div>
                          <div>
                            <strong>{member.name}</strong>
                            <span>Staff ID: {member.user_id}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="staff-contact">
                          <span>
                            <Mail size={14} />
                            {member.email}
                          </span>
                          <span>
                            <Phone size={14} />
                            {member.phone || "Not provided"}
                          </span>
                        </div>
                      </td>

                      <td>
                        <span className="staff-role">
                          {getRoleLabel(member.role)}
                        </span>
                      </td>

                      <td>
                        <div className="staff-branch-list">
                          {memberBranches.length > 0 ? (
                            memberBranches.map((branch) => (
                              <span
                                className="staff-branch-chip"
                                key={branch.branch_id}
                              >
                                <MapPin size={13} />
                                {branch.branch_name}
                              </span>
                            ))
                          ) : (
                            <span className="staff-no-branch">
                              Not assigned
                            </span>
                          )}
                        </div>
                      </td>

                      <td>
                        <span
                          className={`staff-status ${
                            member.status === "active"
                              ? "status-active"
                              : "status-suspended"
                          }`}
                        >
                          {member.status}
                        </span>
                      </td>

                      <td>
                        <div className="staff-actions">
                          <button
                            className="staff-edit-button"
                            onClick={() => openEditModal(member)}
                            title="Edit staff"
                          >
                            <Pencil size={16} />
                          </button>

                          <button
                            className={`staff-status-button ${
                              member.status === "active"
                                ? "suspend-action"
                                : "activate-action"
                            }`}
                            onClick={() => toggleStatus(member)}
                            title={
                              member.status === "active"
                                ? "Suspend staff"
                                : "Activate staff"
                            }
                          >
                            <Power size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="staff-table-footer">
          Showing {filteredStaff.length} of {staff.length} staff members
        </div>
      </section>

      {modalOpen && (
        <div
          className="staff-modal-overlay"
          onClick={closeModal}
        >
          <div
            className="staff-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="staff-modal-header">
              <div>
                <h2>
                  {editingStaff
                    ? "Edit Staff Member"
                    : "Add Staff Member"}
                </h2>
                <p>
                  {editingStaff
                    ? "Update employee information, role and branch assignments."
                    : "Enter employee details and select their branches."}
                </p>
              </div>

              <button
                onClick={closeModal}
                disabled={saving}
              >
                <X size={21} />
              </button>
            </div>

            {error && (
              <div className="staff-alert staff-alert-error">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="staff-form-grid">
                <label>
                  Full Name *
                  <input
                    name="name"
                    value={form.name}
                    onChange={handleChange}
                    placeholder="Enter employee name"
                    required
                  />
                </label>

                <label>
                  Email Address *
                  <input
                    type="email"
                    name="email"
                    value={form.email}
                    onChange={handleChange}
                    placeholder="employee@example.com"
                    required
                    disabled={Boolean(editingStaff)}
                  />
                </label>

                <label>
                  Phone Number
                  <input
                    name="phone"
                    value={form.phone}
                    onChange={handleChange}
                    placeholder="Enter phone number"
                  />
                </label>

                {!editingStaff && (
                  <label>
                    Login Password *
                    <input
                      type="password"
                      name="password"
                      value={form.password}
                      onChange={handleChange}
                      placeholder="Minimum 8 characters"
                      minLength={8}
                      required
                    />
                  </label>
                )}

                <label>
                  Staff Role *
                  <select
                    name="role"
                    value={form.role}
                    onChange={handleChange}
                    required
                  >
                    <option value="manager">Manager</option>
                    <option value="cashier">Cashier</option>
                    <option value="captain">Captain</option>
                    <option value="kitchen">Kitchen Staff</option>
                    <option value="staff">General Staff</option>
                  </select>
                </label>
              </div>

              <div className="staff-branch-selection">
                <div className="staff-branch-selection-heading">
                  <div>
                    <strong>Assign Branches *</strong>
                    <p>
                      Select every branch where this employee can work.
                    </p>
                  </div>
                  <span>
                    {form.branch_ids.length} selected
                  </span>
                </div>

                <div className="staff-branch-options">
                  {activeBranches.length === 0 ? (
                    <p className="staff-no-branches">
                      No active branches available.
                    </p>
                  ) : (
                    activeBranches.map((branch) => {
                      const selected = form.branch_ids.includes(
                        String(branch.id)
                      );

                      return (
                        <label
                          key={branch.id}
                          className={`staff-branch-option ${
                            selected ? "selected" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleBranch(branch.id)}
                          />

                          <span className="staff-branch-checkbox">
                            {selected && <Check size={14} />}
                          </span>

                          <span className="staff-branch-option-icon">
                            <Building2 size={18} />
                          </span>

                          <span className="staff-branch-option-details">
                            <strong>{branch.branch_name}</strong>
                            <small>
                              {branch.branch_code}
                              {branch.city ? ` · ${branch.city}` : ""}
                            </small>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                {form.branch_ids.length === 0 && (
                  <p className="staff-branch-warning">
                    Select at least one branch to continue.
                  </p>
                )}
              </div>

              <div className="staff-form-note">
                {editingStaff
                  ? "The employee's existing login password will remain unchanged."
                  : "The employee can use this email and password to log in."}
              </div>

              <div className="staff-modal-actions">
                <button
                  type="button"
                  className="staff-cancel-button"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="staff-primary-button"
                  disabled={saving || form.branch_ids.length === 0}
                >
                  {saving
                    ? "Saving..."
                    : editingStaff
                    ? "Save Changes"
                    : "Add Staff Member"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Staff;
