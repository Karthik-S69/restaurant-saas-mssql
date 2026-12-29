import "./Dashboard.css";
import { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useNavigate } from "react-router-dom";
import api from "../../services/api";
import RestaurantProfile from "../Settings/RestaurantProfile";
import RolePermissions from "../Settings/RolePermissions";
import Branches from "../Branches/Branches";
import BranchSettings from "../Branches/BranchSettings";
import MenuModule from "../Menu/Menu";
import Categories from "../Menu/Categories";
import POS from "../POS/POS";
import Orders from "../Orders/Orders";
import Kitchen from "../Kitchen/Kitchen";
import Tables from "../Tables/Tables";
import Inventory from "../Inventory/Inventory";
import Purchases from "../Purchases/Purchases";
import Suppliers from "../Suppliers/Suppliers";
import Customers from "../Customers/Customers";
import Staff from "../Staff/Staff";
import Reports from "../Reports/Reports";
import Recipes from "../Recipes/Recipes";
import FinanceDashboard from "../Finance/FinanceDashboard";
import NotificationBell from "../../components/NotificationBell";
import OnlineDelivery from "../OnlineDelivery/OnlineDelivery";
import OnlineOrders from "../OnlineOrders/OnlineOrders";
import BranchAnalysis from "../BranchAnalysis/BranchAnalysis";
import {
  LayoutDashboard,
  ShoppingCart,
  ClipboardList,
  Utensils,
  ChefHat,
  Package,
  ShoppingBag,
  Truck,
  Users,
  UserRound,
  BarChart3,
  Building2,
  Settings,
  Bell,
  Search,
  Menu,
  X,
  LogOut,
  ChevronDown,
  Plus,
  ArrowUpRight,
  Clock,
  IndianRupee,
  TrendingUp,
  CalendarDays,
  MoreHorizontal,
  SlidersHorizontal,
  Tags,
  Wallet,
  ShieldCheck,
  GitCompare,
} from "lucide-react";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const navigation = [
  {
    title: "OVERVIEW",
    items: [
      { name: "Dashboard", icon: LayoutDashboard },
      { name: "POS Billing", icon: ShoppingCart },
      { name: "Orders", icon: ClipboardList },
      { name: "Tables", icon: Utensils },
    ],
  },
  {
    title: "RESTAURANT",
    items: [
      { name: "Menu Management", icon: ChefHat },
      { name: "Category Management", icon: Tags },
      { name: "Kitchen Display", icon: ChefHat },
      { name: "Inventory", icon: Package },
      { name: "Recipes", icon: ChefHat },

      { name: "Purchases", icon: ShoppingBag },
      { name: "Suppliers", icon: Truck },
      { name: "Customers", icon: Users },
      { name: "Staff", icon: UserRound },
      { name: "Branches", icon: Building2 },
      { name: "Branch Settings", icon: SlidersHorizontal },
      { name: "Online Delivery", icon: ShoppingBag },
      { name: "Online Orders", icon: ClipboardList },
    ],
  },
  {
    title: "INSIGHTS",
    items: [
      { name: "Reports", icon: BarChart3 },
      { name: "Finance", icon: Wallet },
      { name: "Branch Analysis", icon: GitCompare },
      { name: "Settings", icon: Settings },
      { name: "Role & Permissions", icon: ShieldCheck },
    ],
  },
];

const statusColors = {
  COMPLETED: "#16a34a",
  PLACED: "#3b82f6",
  PREPARING: "#f59e0b",
  READY: "#8b5cf6",
  CANCELLED: "#ef4444",
  DRAFT: "#94a3b8",
  DEFAULT: "#64748b",
};

// Return today's date in the restaurant's configured timezone.
const getDateInTimezone = (timezone = "Asia/Kolkata") => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
};

// Calculate a date range for the selected sales period.
const getSalesDateRange = (period, timezone) => {
  const today = getDateInTimezone(timezone);
  const currentDate = new Date(`${today}T00:00:00.000Z`);
  const year = currentDate.getUTCFullYear();
  const month = currentDate.getUTCMonth();
  const day = currentDate.getUTCDate();

  if (period === "today") {
    return { from: today, to: today };
  }

  if (period === "week") {
    const daysFromMonday = (currentDate.getUTCDay() + 6) % 7;
    const monday = new Date(currentDate);
    monday.setUTCDate(day - daysFromMonday);

    return {
      from: monday.toISOString().slice(0, 10),
      to: today,
    };
  }

  if (period === "month") {
    return {
      from: `${year}-${String(month + 1).padStart(2, "0")}-01`,
      to: today,
    };
  }

  if (period === "year") {
    return { from: `${year}-01-01`, to: today };
  }

  return { from: today, to: today };
};

function Dashboard() {
  const {
    user,
    logout,
    activeBranch,
    availableBranches,
    setActiveBranch,
    branchSwitching,
  } = useAuth();
  const navigate = useNavigate();
  const [financePermission, setFinancePermission] = useState(false);
  const [branchAnalysisPermissions, setBranchAnalysisPermissions] = useState(
    {},
  );

  const [activePage, setActivePage] = useState("Dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [restaurantDropdownOpen, setRestaurantDropdownOpen] = useState(false);

  const [dashboardData, setDashboardData] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState("");

  // Sales overview controls
  const [salesPeriod, setSalesPeriod] = useState("week");
  const [chartType, setChartType] = useState("area");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesError, setSalesError] = useState("");

  // Load dashboard information
  const fetchDashboard = async () => {
    try {
      setDashboardLoading(true);
      setDashboardError("");

      const response = await api.get("/dashboard/overview");

      setDashboardData(response.data);
    } catch (error) {
      console.error("Dashboard loading error:", error);

      setDashboardError(
        error.response?.data?.message ||
          "Unable to load your restaurant dashboard.",
      );
    } finally {
      setDashboardLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, [activeBranch?.branch_id]);

  // Reload only the sales graph when its date range changes.
  const fetchSalesRange = async (from, to) => {
    if (!from || !to || from > to) {
      return;
    }

    try {
      setSalesLoading(true);
      setSalesError("");

      const response = await api.get("/dashboard/overview", {
        params: { from, to },
      });

      setDashboardData((previous) => ({
        ...previous,
        dailySales: response.data.dailySales || [],
        salesRange: response.data.salesRange,
      }));
    } catch (error) {
      console.error("Sales overview loading error:", error);
      setSalesError(
        error.response?.data?.message ||
          "Unable to load sales data for this period.",
      );
    } finally {
      setSalesLoading(false);
    }
  };

  const handleSalesPeriodChange = (period) => {
    setSalesPeriod(period);
    setSalesError("");

    if (period === "custom") {
      setCustomFrom(dashboardData?.salesRange?.from || "");
      setCustomTo(dashboardData?.salesRange?.to || "");
      return;
    }

    const range = getSalesDateRange(
      period,
      dashboardData?.restaurant?.timezone || "Asia/Kolkata",
    );

    fetchSalesRange(range.from, range.to);
  };

  const applyCustomSalesRange = () => {
    if (!customFrom || !customTo) {
      setSalesError("Please select both a start date and an end date.");
      return;
    }

    if (customFrom > customTo) {
      setSalesError("Start date cannot be after end date.");
      return;
    }

    fetchSalesRange(customFrom, customTo);
  };

  const restaurant = dashboardData?.restaurant;
  const statsData = dashboardData?.stats;

  const dailySales = dashboardData?.dailySales || [];
  const orderStatus = dashboardData?.orderStatus || [];
  const recentOrders = dashboardData?.recentOrders || [];
  const popularItems = dashboardData?.popularItems || [];

  const restaurantName = restaurant?.name || "My Restaurant";
  const restaurantRole = restaurant?.role || "Owner";
  const normalizedRole = String(restaurantRole).toLowerCase();
  useEffect(() => {
    const checkBranchAnalysisPermissions = async () => {
      if (normalizedRole === "owner") {
        setBranchAnalysisPermissions({
          "branch_analysis.view": true,
          "branch_analysis.view_sales": true,
          "branch_analysis.view_expenses": true,
          "branch_analysis.view_profit": true,
          "branch_analysis.view_details": true,
        });
        return;
      }

      try {
        const response = await api.get("/permissions");
        const rolePermissions = response.data?.matrix?.[normalizedRole] || {};

        setBranchAnalysisPermissions(rolePermissions);
      } catch (error) {
        console.error("Branch Analysis permission check failed:", error);
        setBranchAnalysisPermissions({});
      }
    };

    checkBranchAnalysisPermissions();
  }, [normalizedRole]);

  const canAccessBranchAnalysis =
    branchAnalysisPermissions["branch_analysis.view"] === true ||
    branchAnalysisPermissions["branch_analysis.view"] === 1;

  useEffect(() => {
    const checkFinancePermission = async () => {
      if (normalizedRole !== "manager") {
        setFinancePermission(false);
        return;
      }

      try {
        const response = await api.get("/permissions");

        const managerPermissions = response.data?.matrix?.manager || {};

        console.log("Permissions API response:", response.data);
        console.log("Manager permissions:", managerPermissions);
        console.log(
          "Finance overview permission:",
          managerPermissions["finance.view_overview"],
        );

        setFinancePermission(
          managerPermissions["finance.view_overview"] === true ||
            managerPermissions["finance.view_overview"] === 1,
        );
      } catch (error) {
        console.error("Finance permission check failed:", error);
        setFinancePermission(false);
      }
    };

    checkFinancePermission();
  }, [normalizedRole]);

  const canAccessFinance =
    normalizedRole === "owner" ||
    normalizedRole === "admin" ||
    (normalizedRole === "manager" && financePermission);
  const canManagePermissions = ["owner", "admin", "manager"].includes(
    String(restaurantRole).toLowerCase(),
  );

  const timezone = restaurant?.timezone || "Asia/Kolkata";

  // Format currency
  const formatCurrency = (amount) => {
    if (amount === null || amount === undefined) {
      return "—";
    }

    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: restaurant?.currency || "INR",
      maximumFractionDigits: 2,
    }).format(Number(amount));
  };

  // Format date according to restaurant timezone
  const formatDashboardDate = (date) => {
    if (!date) return "—";

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return "—";
    }

    return parsedDate.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      timeZone: timezone,
    });
  };

  // Format time according to restaurant timezone
  const formatDashboardTime = (date) => {
    if (!date) return "—";

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return "—";
    }

    return parsedDate.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timezone,
    });
  };

  // Prepare sales chart data. Treat API dates as date-only values so
  // browser timezone conversion cannot shift the displayed calendar day.
  const salesChartData = dailySales.map((item) => ({
    ...item,
    day: new Date(`${item.date}T00:00:00.000Z`).toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
    totalSales: Number(item.totalSales || 0),
  }));

  const selectedSalesTotal = dailySales.reduce(
    (total, item) => total + Number(item.totalSales || 0),
    0,
  );

  // Prepare order status chart data
  const orderChartData = orderStatus.map((item) => ({
    name: item.status.replaceAll("_", " "),
    value: Number(item.total || 0),
    color: statusColors[item.status] || statusColors.DEFAULT,
  }));

  // Logout
  const handleLogout = async () => {
    try {
      await logout();
      navigate("/login");
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  // Sidebar navigation: switch modules without leaving the Dashboard layout.
  const handleNavigation = (name) => {
    setSidebarOpen(false);
    setActivePage(name);
  };

  // Dashboard statistics
  const stats = [
    {
      title: "Today's Revenue",
      value: formatCurrency(statsData?.todaySales),
      description: "Completed sales today",
      icon: IndianRupee,
      color: "green",
    },
    {
      title: "Total Orders",
      value: statsData?.totalOrders ?? "—",
      description: "Orders recorded today",
      icon: ShoppingCart,
      color: "blue",
    },
    {
      title: "Total Customers",
      value: statsData?.totalCustomers ?? "—",
      description: "Active registered customers",
      icon: Users,
      color: "purple",
    },
    {
      title: "Pending Orders",
      value: statsData?.pendingOrders ?? "—",
      description: "Orders awaiting completion",
      icon: Clock,
      color: "orange",
    },
  ];

  return (
    <div className="app-shell">
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <button
          className="sidebar-overlay"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`app-sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-symbol">
            <Utensils size={22} />
          </div>

          <div>
            <h2>Restora</h2>
            <span>RESTAURANT CLOUD</span>
          </div>

          <button
            className="mobile-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Restaurant Workspace Dropdown */}

        {/* Active Branch Selector */}
        <div className="restaurant-dropdown-wrapper">
          <button
            className={`sidebar-restaurant ${
              restaurantDropdownOpen ? "dropdown-active" : ""
            }`}
            onClick={() => setRestaurantDropdownOpen((previous) => !previous)}
            aria-expanded={restaurantDropdownOpen}
            disabled={branchSwitching}
          >
            <div className="restaurant-avatar">
              <Building2 size={19} />
            </div>

            <div className="restaurant-info">
              <strong>{activeBranch?.branch_name || "Select Branch"}</strong>
              <span>
                {branchSwitching
                  ? "Switching branch..."
                  : restaurantRole + " account"}
              </span>
            </div>

            <ChevronDown
              size={16}
              className={`restaurant-dropdown-arrow ${
                restaurantDropdownOpen ? "rotated" : ""
              }`}
            />
          </button>

          {restaurantDropdownOpen && (
            <div className="restaurant-dropdown-menu">
              <div className="restaurant-dropdown-header">
                <span className="restaurant-dropdown-label">SELECT BRANCH</span>

                <strong>{restaurantName}</strong>

                <span>
                  {availableBranches.length} available branch
                  {availableBranches.length === 1 ? "" : "es"}
                </span>
              </div>

              <div className="restaurant-dropdown-divider" />

              <div className="branch-selector-list">
                {availableBranches.length > 0 ? (
                  availableBranches.map((branch) => {
                    const branchId = branch.branch_id ?? branch.id;

                    const isSelected =
                      String(activeBranch?.branch_id) === String(branchId);

                    return (
                      <button
                        key={branchId}
                        type="button"
                        className={`restaurant-dropdown-item ${
                          isSelected ? "active-branch-item" : ""
                        }`}
                        disabled={branchSwitching || isSelected}
                        onClick={async () => {
                          try {
                            await setActiveBranch(branch);
                            setRestaurantDropdownOpen(false);
                            setActivePage("Dashboard");
                          } catch (error) {
                            console.error("Branch switch error:", error);

                            alert(
                              error.response?.data?.message ||
                                error.message ||
                                "Unable to switch branch.",
                            );
                          }
                        }}
                      >
                        <Building2 size={17} />

                        <span>
                          {branch.branch_name || branch.name}
                          {branch.branch_code ? ` (${branch.branch_code})` : ""}
                        </span>

                        {isSelected && (
                          <span className="branch-selected-check">✓</span>
                        )}
                      </button>
                    );
                  })
                ) : (
                  <div className="restaurant-dropdown-item">
                    No branches available
                  </div>
                )}
              </div>

              <div className="restaurant-dropdown-divider" />

              <button
                className="restaurant-dropdown-item"
                onClick={() => {
                  setRestaurantDropdownOpen(false);
                  handleNavigation("Staff");
                }}
              >
                <Users size={17} />
                <span>Manage Team</span>
              </button>

              <button
                className="restaurant-dropdown-item"
                onClick={() => {
                  setRestaurantDropdownOpen(false);
                  handleNavigation("Settings");
                }}
              >
                <Settings size={17} />
                <span>Restaurant Settings</span>
              </button>

              <div className="restaurant-dropdown-divider" />

              <button
                className="restaurant-dropdown-item logout-item"
                onClick={() => {
                  setRestaurantDropdownOpen(false);
                  handleLogout();
                }}
              >
                <LogOut size={17} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="sidebar-navigation">
          {navigation.map((group) => {
            const visibleItems = group.items.filter((item) => {
              if (item.name === "Finance") return canAccessFinance;

              if (item.name === "Branch Analysis") {
                return canAccessBranchAnalysis;
              }

              if (item.name === "Role & Permissions") {
                return canManagePermissions;
              }

              return true;
            });

            if (visibleItems.length === 0) return null;

            return (
              <div className="nav-group" key={group.title}>
                <p className="nav-group-title">{group.title}</p>

                {visibleItems.map(({ name, icon: Icon }) => (
                  <button
                    key={name}
                    className={`nav-item ${
                      activePage === name ? "active" : ""
                    }`}
                    onClick={() => handleNavigation(name)}
                  >
                    <Icon size={19} />
                    <span>{name}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        {/* Sidebar bottom */}
        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon">
              <TrendingUp size={18} />
            </div>

            <strong>Grow your business</strong>

            <p>Explore tools to manage your restaurant better.</p>

            <button onClick={() => handleNavigation("Settings")}>
              Explore features
              <ArrowUpRight size={15} />
            </button>
          </div>

          <div className="sidebar-footer">
            <span className="online-dot" />
            All systems operational
          </div>
        </div>
      </aside>

      {/* Main application */}
      <main className="app-main">
        {/* Header */}
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={22} />
            </button>

            <div className="breadcrumb">
              <span>Workspace</span>
              <span>/</span>
              <strong>{activePage}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <div className="header-search">
              <Search size={17} />
              <input placeholder="Search anything..." />
              <kbd>⌘ K</kbd>
            </div>

            <NotificationBell onNavigate={handleNavigation} />

            {/* User profile */}
            <div className="profile-wrapper">
              <button
                className="profile-button"
                onClick={() => setProfileOpen(!profileOpen)}
              >
                <div className="profile-avatar">
                  {(user?.name || "U").charAt(0).toUpperCase()}
                </div>

                <div className="profile-details">
                  <strong>{user?.name || "User"}</strong>
                  <span>{restaurantRole}</span>
                </div>

                <ChevronDown size={16} />
              </button>

              {profileOpen && (
                <div className="profile-dropdown">
                  <p>{user?.email}</p>

                  <button onClick={handleLogout}>
                    <LogOut size={16} />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Dashboard content */}
        <div className="dashboard-content">
          {/* Loading state */}
          {dashboardLoading && (
            <section className="module-placeholder">
              <div className="placeholder-icon">
                <Utensils size={30} />
              </div>

              <h2>Loading your dashboard...</h2>
              <p>Fetching your restaurant information.</p>
            </section>
          )}

          {/* Error state */}
          {!dashboardLoading && dashboardError && (
            <section className="module-placeholder">
              <div className="placeholder-icon">
                <Utensils size={30} />
              </div>

              <h2>Dashboard could not load</h2>
              <p>{dashboardError}</p>

              <button className="primary-action" onClick={fetchDashboard}>
                Retry
              </button>
            </section>
          )}

          {/* Actual dashboard */}
          {!dashboardLoading &&
            !dashboardError &&
            activePage === "Dashboard" && (
              <>
                {/* Page heading */}
                <div className="page-heading">
                  <div>
                    <p className="page-eyebrow">RESTAURANT OVERVIEW</p>

                    <h1>
                      Good day, {user?.name?.split(" ")[0] || "there"}! 👋
                    </h1>

                    <p className="page-subtitle">
                      Here's what's happening with your restaurant today.
                    </p>
                  </div>

                  <div className="heading-actions">
                    <button className="date-filter">
                      <CalendarDays size={17} />
                      Today
                      <ChevronDown size={15} />
                    </button>

                    <button
                      className="primary-action"
                      onClick={() => handleNavigation("POS Billing")}
                    >
                      <Plus size={18} />
                      New Order
                    </button>
                  </div>
                </div>

                {/* Statistics cards */}
                <section className="stats-grid">
                  {stats.map((stat) => {
                    const Icon = stat.icon;

                    return (
                      <article className="stat-card" key={stat.title}>
                        <div className="stat-card-top">
                          <div className={`stat-icon ${stat.color}`}>
                            <Icon size={21} />
                          </div>

                          <button
                            className="more-button"
                            aria-label="More options"
                          >
                            <MoreHorizontal size={20} />
                          </button>
                        </div>

                        <p className="stat-title">{stat.title}</p>

                        <h2>{stat.value}</h2>

                        <div className="stat-bottom">
                          <span className="neutral-change">Live data</span>

                          <span>{stat.description}</span>
                        </div>
                      </article>
                    );
                  })}
                </section>

                {/* Sales and order summary */}
                <section className="dashboard-middle">
                  {/* Sales overview */}
                  <article className="panel sales-panel">
                    <div className="panel-heading">
                      <div>
                        <h3>Sales Overview</h3>
                        <p>Revenue performance for your selected period</p>
                      </div>
                    </div>

                    {/* Date period filters */}
                    <div className="sales-controls">
                      <div className="sales-period-buttons">
                        {[
                          { label: "Today", value: "today" },
                          { label: "This Week", value: "week" },
                          { label: "This Month", value: "month" },
                          { label: "This Year", value: "year" },
                          { label: "Custom", value: "custom" },
                        ].map((period) => (
                          <button
                            key={period.value}
                            type="button"
                            className={`sales-period-button ${
                              salesPeriod === period.value ? "active" : ""
                            }`}
                            onClick={() =>
                              handleSalesPeriodChange(period.value)
                            }
                          >
                            {period.label}
                          </button>
                        ))}
                      </div>

                      {salesPeriod === "custom" && (
                        <div className="sales-custom-dates">
                          <input
                            type="date"
                            value={customFrom}
                            max={customTo || getDateInTimezone(timezone)}
                            onChange={(event) =>
                              setCustomFrom(event.target.value)
                            }
                            aria-label="Start date"
                          />

                          <span>to</span>

                          <input
                            type="date"
                            value={customTo}
                            min={customFrom || undefined}
                            max={getDateInTimezone(timezone)}
                            onChange={(event) =>
                              setCustomTo(event.target.value)
                            }
                            aria-label="End date"
                          />

                          <button
                            type="button"
                            className="sales-apply-button"
                            onClick={applyCustomSalesRange}
                          >
                            Apply
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Sales total and chart type */}
                    <div className="sales-chart-toolbar">
                      <div className="sales-total">
                        <h2>{formatCurrency(selectedSalesTotal)}</h2>
                        <span>
                          Total completed sales
                          {dashboardData?.salesRange
                            ? ` · ${dashboardData.salesRange.totalDays} days`
                            : ""}
                        </span>
                      </div>

                      <div className="sales-chart-types">
                        {[
                          { label: "Area", value: "area" },
                          { label: "Bar", value: "bar" },
                          { label: "Line", value: "line" },
                        ].map((type) => (
                          <button
                            key={type.value}
                            type="button"
                            className={`sales-chart-type ${
                              chartType === type.value ? "active" : ""
                            }`}
                            onClick={() => setChartType(type.value)}
                          >
                            {type.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Sales chart */}
                    <div className="chart-container">
                      {salesLoading ? (
                        <div className="sales-chart-message">
                          Loading sales data...
                        </div>
                      ) : salesError ? (
                        <div className="sales-chart-message">{salesError}</div>
                      ) : salesChartData.length > 0 ? (
                        <ResponsiveContainer width="100%" height={280}>
                          {chartType === "bar" ? (
                            <BarChart
                              data={salesChartData}
                              margin={{
                                top: 10,
                                right: 15,
                                left: 5,
                                bottom: 5,
                              }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                vertical={false}
                                stroke="#e8eee9"
                              />
                              <XAxis
                                dataKey="day"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: "#829087", fontSize: 12 }}
                              />
                              <YAxis
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: "#829087", fontSize: 11 }}
                                tickFormatter={(value) => `₹${value}`}
                              />
                              <Tooltip
                                formatter={(value) => [
                                  formatCurrency(value),
                                  "Sales",
                                ]}
                                contentStyle={{
                                  borderRadius: "10px",
                                  border: "1px solid #e5ece7",
                                }}
                              />
                              <Bar
                                dataKey="totalSales"
                                fill="#15945b"
                                radius={[5, 5, 0, 0]}
                              />
                            </BarChart>
                          ) : chartType === "line" ? (
                            <LineChart
                              data={salesChartData}
                              margin={{
                                top: 10,
                                right: 15,
                                left: 5,
                                bottom: 5,
                              }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                vertical={false}
                                stroke="#e8eee9"
                              />
                              <XAxis
                                dataKey="day"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: "#829087", fontSize: 12 }}
                              />
                              <YAxis
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: "#829087", fontSize: 11 }}
                                tickFormatter={(value) => `₹${value}`}
                              />
                              <Tooltip
                                formatter={(value) => [
                                  formatCurrency(value),
                                  "Sales",
                                ]}
                                contentStyle={{
                                  borderRadius: "10px",
                                  border: "1px solid #e5ece7",
                                }}
                              />
                              <Line
                                type="monotone"
                                dataKey="totalSales"
                                stroke="#15945b"
                                strokeWidth={3}
                                dot={{ r: 4, fill: "#15945b" }}
                                activeDot={{ r: 7 }}
                              />
                            </LineChart>
                          ) : (
                            <AreaChart
                              data={salesChartData}
                              margin={{
                                top: 10,
                                right: 15,
                                left: 5,
                                bottom: 5,
                              }}
                            >
                              <defs>
                                <linearGradient
                                  id="salesGradient"
                                  x1="0"
                                  y1="0"
                                  x2="0"
                                  y2="1"
                                >
                                  <stop
                                    offset="0%"
                                    stopColor="#15945b"
                                    stopOpacity={0.28}
                                  />
                                  <stop
                                    offset="95%"
                                    stopColor="#15945b"
                                    stopOpacity={0.02}
                                  />
                                </linearGradient>
                              </defs>
                              <CartesianGrid
                                strokeDasharray="3 3"
                                vertical={false}
                                stroke="#e8eee9"
                              />
                              <XAxis
                                dataKey="day"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: "#829087", fontSize: 12 }}
                              />
                              <YAxis
                                axisLine={false}
                                tickLine={false}
                                tick={{ fill: "#829087", fontSize: 11 }}
                                tickFormatter={(value) => `₹${value}`}
                              />
                              <Tooltip
                                formatter={(value) => [
                                  formatCurrency(value),
                                  "Sales",
                                ]}
                                contentStyle={{
                                  borderRadius: "10px",
                                  border: "1px solid #e5ece7",
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="totalSales"
                                stroke="#15945b"
                                strokeWidth={3}
                                fill="url(#salesGradient)"
                                activeDot={{ r: 6 }}
                              />
                            </AreaChart>
                          )}
                        </ResponsiveContainer>
                      ) : (
                        <div className="sales-chart-message">
                          No sales data available for this period.
                        </div>
                      )}
                    </div>
                  </article>

                  {/* Order summary */}
                  <article className="panel order-summary-panel">
                    <div className="panel-heading">
                      <div>
                        <h3>Order Summary</h3>
                        <p>Today's order status</p>
                      </div>

                      <button className="more-button" aria-label="More options">
                        <MoreHorizontal size={20} />
                      </button>
                    </div>

                    <div className="order-summary-number">
                      <strong>{statsData?.totalOrders ?? 0}</strong>

                      <span>Total orders today</span>
                    </div>

                    {orderChartData.length > 0 ? (
                      <>
                        <div
                          style={{
                            width: "100%",
                            height: 190,
                            marginTop: 10,
                          }}
                        >
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={orderChartData}
                                dataKey="value"
                                nameKey="name"
                                cx="50%"
                                cy="50%"
                                innerRadius={48}
                                outerRadius={75}
                                paddingAngle={3}
                              >
                                {orderChartData.map((entry, index) => (
                                  <Cell
                                    key={`status-${index}`}
                                    fill={entry.color}
                                  />
                                ))}
                              </Pie>

                              <Tooltip />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>

                        <div className="order-legend">
                          {orderChartData.map((item) => (
                            <div
                              key={item.name}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 10,
                                marginBottom: 9,
                                fontSize: 13,
                              }}
                            >
                              <span
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 8,
                                }}
                              >
                                <span
                                  style={{
                                    width: 9,
                                    height: 9,
                                    borderRadius: "50%",
                                    background: item.color,
                                  }}
                                />

                                {item.name}
                              </span>

                              <strong>{item.value}</strong>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="module-placeholder">
                        <p>No orders recorded today.</p>
                      </div>
                    )}

                    <button
                      className="text-link"
                      onClick={() => handleNavigation("Orders")}
                    >
                      View all orders
                      <ArrowUpRight size={15} />
                    </button>
                  </article>
                </section>

                {/* Recent orders and popular items */}
                <section className="dashboard-bottom">
                  {/* Recent orders */}
                  <article className="panel recent-orders-panel">
                    <div className="panel-heading">
                      <div>
                        <h3>Recent Orders</h3>
                        <p>Latest transactions from your restaurant</p>
                      </div>

                      <button
                        className="text-link"
                        onClick={() => handleNavigation("Orders")}
                      >
                        View all
                        <ArrowUpRight size={15} />
                      </button>
                    </div>

                    <div className="table-scroll">
                      <table className="orders-table">
                        <thead>
                          <tr>
                            <th>ORDER ID</th>
                            <th>CUSTOMER</th>
                            <th>TYPE</th>
                            <th>AMOUNT</th>
                            <th>STATUS</th>
                            <th>TIME</th>
                          </tr>
                        </thead>

                        <tbody>
                          {recentOrders.length > 0 ? (
                            recentOrders.map((order) => (
                              <tr key={order.id}>
                                <td>
                                  <strong>{order.order_number}</strong>
                                </td>

                                <td>
                                  {order.customer_name || "Walk-in Customer"}
                                </td>

                                <td>
                                  {order.order_type?.replaceAll("_", " ") ||
                                    "—"}
                                </td>

                                <td>
                                  <strong>
                                    {formatCurrency(order.grand_total)}
                                  </strong>
                                </td>

                                <td>
                                  <span
                                    style={{
                                      display: "inline-block",
                                      padding: "5px 9px",
                                      borderRadius: 20,
                                      fontSize: 11,
                                      fontWeight: 600,
                                      color:
                                        statusColors[order.order_status] ||
                                        statusColors.DEFAULT,
                                      background: `${
                                        statusColors[order.order_status] ||
                                        statusColors.DEFAULT
                                      }18`,
                                    }}
                                  >
                                    {order.order_status}
                                  </span>
                                </td>

                                <td>{formatDashboardTime(order.created_at)}</td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td
                                colSpan="6"
                                style={{
                                  textAlign: "center",
                                  padding: 30,
                                }}
                              >
                                No orders recorded yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </article>

                  {/* Popular items */}
                  <article className="panel popular-panel">
                    <div className="panel-heading">
                      <div>
                        <h3>Popular Items</h3>
                        <p>Best sellers this week</p>
                      </div>

                      <button className="more-button" aria-label="More options">
                        <MoreHorizontal size={20} />
                      </button>
                    </div>

                    <div className="popular-list">
                      {popularItems.length > 0 ? (
                        popularItems.map((item, index) => (
                          <div
                            key={`${item.itemName}-${index}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 12,
                              padding: "13px 0",
                              borderBottom: "1px solid #edf1ee",
                            }}
                          >
                            <div>
                              <strong
                                style={{
                                  display: "block",
                                  fontSize: 13,
                                  color: "#25372c",
                                }}
                              >
                                {index + 1}. {item.itemName}
                              </strong>

                              <span
                                style={{
                                  fontSize: 12,
                                  color: "#839087",
                                }}
                              >
                                {item.totalQuantity} sold
                              </span>
                            </div>

                            <strong
                              style={{
                                fontSize: 13,
                                color: "#158052",
                              }}
                            >
                              {formatCurrency(item.totalSales)}
                            </strong>
                          </div>
                        ))
                      ) : (
                        <div className="module-placeholder">
                          <p>No popular items available this week.</p>
                        </div>
                      )}
                    </div>
                  </article>
                </section>
              </>
            )}

          {/* Other modules - keep every module inside the Dashboard layout */}
          {!dashboardLoading &&
            !dashboardError &&
            activePage !== "Dashboard" &&
            (activePage === "POS Billing" ? (
              <POS />
            ) : activePage === "Orders" ? (
              <Orders />
            ) : activePage === "Tables" ? (
              <Tables />
            ) : activePage === "Menu Management" ? (
              <MenuModule />
            ) : activePage === "Category Management" ? (
              <Categories />
            ) : activePage === "Kitchen Display" ? (
              <Kitchen />
            ) : activePage === "Inventory" ? (
              <Inventory />
            ) : activePage === "Recipes" ? (
              <Recipes />
            ) : activePage === "Purchases" ? (
              <Purchases />
            ) : activePage === "Online Delivery" ? (
              <OnlineDelivery />
            ) : activePage === "Online Orders" ? (
              <OnlineOrders />
            ) : activePage === "Suppliers" ? (
              <Suppliers />
            ) : activePage === "Customers" ? (
              <Customers />
            ) : activePage === "Staff" ? (
              <Staff />
            ) : activePage === "Branches" ? (
              <Branches />
            ) : activePage === "Branch Settings" ? (
              <BranchSettings />
            ) : activePage === "Role & Permissions" ? (
              canManagePermissions ? (
                <RolePermissions />
              ) : (
                <section className="module-placeholder">
                  <div className="placeholder-icon">
                    <ShieldCheck size={30} />
                  </div>
                  <h2>Access denied</h2>
                  <p>You do not have permission to manage role permissions.</p>
                </section>
              )
            ) : activePage === "Settings" ? (
              <RestaurantProfile />
            ) : activePage === "Reports" ? (
              <Reports />
            ) : activePage === "Finance" ? (
              canAccessFinance ? (
                <FinanceDashboard />
              ) : (
                <section className="module-placeholder">
                  <div className="placeholder-icon">
                    <Wallet size={30} />
                  </div>

                  <h2>Access denied</h2>
                  <p>You do not have permission to access Finance.</p>
                </section>
              )
            ) : activePage === "Branch Analysis" ? (
              canAccessBranchAnalysis ? (
                <BranchAnalysis permissions={branchAnalysisPermissions} />
              ) : (
                <section className="module-placeholder">
                  <div className="placeholder-icon">
                    <ShieldCheck size={30} />
                  </div>
                  <h2>Access denied</h2>
                  <p>You do not have permission to access Branch Analysis.</p>
                </section>
              )
            ) : (
              <section className="module-placeholder">
                <div className="placeholder-icon">
                  <Utensils size={30} />
                </div>

                <p className="page-eyebrow">RESTAURANT WORKSPACE</p>

                <h1>{activePage}</h1>

                <p>The {activePage} module is not available yet.</p>

                <button
                  className="primary-action"
                  onClick={() => handleNavigation("Dashboard")}
                >
                  <LayoutDashboard size={17} />
                  Back to Dashboard
                </button>
              </section>
            ))}
        </div>
      </main>
    </div>
  );
}

export default Dashboard;
