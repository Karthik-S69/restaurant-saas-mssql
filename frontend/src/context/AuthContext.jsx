
import { createContext, useContext, useEffect, useState } from "react";
import api from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [activeMembership, setActiveMembershipState] = useState(null);

  const [activeBranch, setActiveBranchState] = useState(null);
  const [availableBranches, setAvailableBranches] = useState([]);

  const [loading, setLoading] = useState(true);
  const [branchSwitching, setBranchSwitching] = useState(false);

  const updateBranchData = (membership, selectedBranch = null) => {
    const branches = membership?.branches || [];

    setAvailableBranches(branches);

    if (selectedBranch) {
      setActiveBranchState(selectedBranch);
      return;
    }

    setActiveBranchState(null);
  };

  const loadUser = async () => {
    try {
      const response = await api.get("/auth/me");

      const membership = response.data.activeMembership || null;

      setUser(response.data.user || null);
      setMemberships(response.data.memberships || []);
      setActiveMembershipState(membership);

      updateBranchData(
        membership,
        response.data.activeBranch || null
      );
    } catch (error) {
      setUser(null);
      setMemberships([]);
      setActiveMembershipState(null);
      setActiveBranchState(null);
      setAvailableBranches([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUser();
  }, []);

  // Login
  const login = async (email, password) => {
    const response = await api.post("/auth/login", {
      email,
      password,
    });

    const membership = response.data.activeMembership || null;

    setUser(response.data.user || null);
    setMemberships(response.data.memberships || []);
    setActiveMembershipState(membership);

    updateBranchData(
      membership,
      response.data.activeBranch || null
    );

    return response.data;
  };

  // Select restaurant membership
  const setActiveMembership = async (membership) => {
    const membershipId =
      membership?.membership_id ?? membership?.id;

    if (!membershipId) {
      throw new Error("Membership ID is missing.");
    }

    const response = await api.post("/auth/select-membership", {
      membershipId,
    });

    const selectedMembership = response.data.activeMembership;

    if (!selectedMembership) {
      throw new Error(
        "Backend did not return the selected membership."
      );
    }

    setActiveMembershipState(selectedMembership);

    updateBranchData(
      selectedMembership,
      response.data.activeBranch || null
    );

    return selectedMembership;
  };

  // Select active branch using backend validation
  const setActiveBranch = async (branch) => {
    const branchId = branch?.branch_id ?? branch?.id;

    if (!branchId) {
      throw new Error("Invalid branch selection.");
    }

    if (String(activeBranch?.branch_id) === String(branchId)) {
      return activeBranch;
    }

    try {
      setBranchSwitching(true);

      const response = await api.post("/auth/select-branch", {
        branchId: Number(branchId),
      });

      if (!response.data.success || !response.data.activeBranch) {
        throw new Error(
          response.data.message || "Unable to switch branch."
        );
      }

      setActiveBranchState(response.data.activeBranch);

      return response.data.activeBranch;
    } finally {
      setBranchSwitching(false);
    }
  };

  // Register
  const register = async (formData) => {
    const response = await api.post("/auth/register", formData);

    setUser(response.data.user || null);
    setActiveMembershipState(response.data.activeMembership || null);

    await loadMemberships();

    return response.data;
  };

  // Reload memberships and selected branch
  const loadMemberships = async () => {
    const response = await api.get("/auth/me");

    const membership = response.data.activeMembership || null;

    setUser(response.data.user || null);
    setMemberships(response.data.memberships || []);
    setActiveMembershipState(membership);

    updateBranchData(
      membership,
      response.data.activeBranch || null
    );

    return response.data;
  };

  // Logout
  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      setUser(null);
      setMemberships([]);
      setActiveMembershipState(null);
      setActiveBranchState(null);
      setAvailableBranches([]);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        memberships,
        activeMembership,
        activeBranch,
        availableBranches,
        branchSwitching,
        loading,
        login,
        register,
        logout,
        setActiveMembership,
        setActiveBranch,
        loadMemberships,
        loadUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
