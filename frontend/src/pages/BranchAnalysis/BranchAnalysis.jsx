
import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  ShoppingCart,
  IndianRupee,
  TrendingUp,
  Wallet,
  RefreshCw,
  Eye,
  X,
} from "lucide-react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api from "../../services/api";
import "./BranchAnalysis.css";

const today = () => {
  const date = new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};

const getRange = (period) => {
  const end = new Date(`${today()}T00:00:00`);
  const start = new Date(end);

  if (period === "yesterday") {
    start.setDate(start.getDate() - 1);
    return {
      from: start.toISOString().slice(0, 10),
      to: start.toISOString().slice(0, 10),
    };
  }

  if (period === "week") {
    const daysFromMonday = (end.getDay() + 6) % 7;
    start.setDate(start.getDate() - daysFromMonday);
  } else if (period === "month") {
    start.setDate(1);
  }

  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  };
};

const unwrap = (response) => response?.data?.data ?? response?.data ?? null;

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatCurrency = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(toNumber(value));

const getBranchId = (branch) =>
  String(branch.branchId ?? branch.branch_id ?? branch.id);

const getBranchName = (branch) =>
  branch.branchName ?? branch.branch_name ?? branch.name ?? "Branch";

const getSales = (branch) =>
  toNumber(branch.totalSales ?? branch.total_sales ?? branch.sales);

const getOrders = (branch) =>
  toNumber(branch.totalOrders ?? branch.total_orders ?? branch.orders);

const getExpenses = (branch) =>
  toNumber(branch.totalExpenses ?? branch.total_expenses ?? branch.expenses);

const getProfit = (branch) =>
  toNumber(branch.netProfit ?? branch.net_profit ?? branch.profit);

export default function BranchAnalysis({ permissions = {} }) {
  const [period, setPeriod] = useState("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [dateRange, setDateRange] = useState(() => getRange("month"));

  const [overview, setOverview] = useState(null);
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [profit, setProfit] = useState([]);
  const [masterAnalysis, setMasterAnalysis] = useState(null);
  const [masterError, setMasterError] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [branchDetails, setBranchDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState("all");
  const [comparisonMetric, setComparisonMetric] = useState("sales");

  const canViewSales = Boolean(permissions["branch_analysis.view_sales"]);
  const canViewExpenses = Boolean(permissions["branch_analysis.view_expenses"]);
  const canViewProfit = Boolean(permissions["branch_analysis.view_profit"]);
  const canViewDetails = Boolean(permissions["branch_analysis.view_details"]);

  const loadData = async (range = dateRange) => {
    try {
      setLoading(true);
      setError("");

      const params = { from: range.from, to: range.to };

      const requests = [
        api.get("/branch-analysis/overview", { params }),
        canViewSales
          ? api.get("/branch-analysis/sales", { params })
          : Promise.resolve(null),
        canViewExpenses
          ? api.get("/branch-analysis/expenses", { params })
          : Promise.resolve(null),
        canViewProfit
          ? api.get("/branch-analysis/profit", { params })
          : Promise.resolve(null),
      ];

      const [overviewResponse, salesResponse, expensesResponse, profitResponse] =
        await Promise.all(requests);

      const overviewData = unwrap(overviewResponse);
      setOverview(overviewData);

      setSales(
        canViewSales && salesResponse
          ? (Array.isArray(unwrap(salesResponse))
              ? unwrap(salesResponse)
              : unwrap(salesResponse)?.branches || [])
          : [],
      );

      setExpenses(
        canViewExpenses && expensesResponse
          ? (Array.isArray(unwrap(expensesResponse))
              ? unwrap(expensesResponse)
              : unwrap(expensesResponse)?.branches || [])
          : [],
      );

      setProfit(
        canViewProfit && profitResponse
          ? (Array.isArray(unwrap(profitResponse))
              ? unwrap(profitResponse)
              : unwrap(profitResponse)?.branches || [])
          : [],
      );

      // Load the detailed Master Branch Analysis dataset separately so a
      // master-query failure does not hide the existing branch summary.
      try {
        setMasterError("");
        const masterResponse = await api.get("/branch-analysis/master", { params });
        setMasterAnalysis(unwrap(masterResponse));
      } catch (masterErr) {
        console.error("Master Branch Analysis loading error:", masterErr);
        setMasterAnalysis(null);
        setMasterError(
          masterErr.response?.data?.message ||
            "Detailed branch analytics could not be loaded.",
        );
      }
    } catch (err) {
      console.error("Branch Analysis loading error:", err);
      setError(
        err.response?.data?.message ||
          "Unable to load Branch Analysis. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(dateRange);
    // Reload when date range or available permissions change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    dateRange.from,
    dateRange.to,
    canViewSales,
    canViewExpenses,
    canViewProfit,
  ]);

  const branchRows = useMemo(() => {
    const baseBranches = overview?.branches || [];

    return baseBranches.map((branch) => {
      const id = getBranchId(branch);
      const salesRow = sales.find((item) => getBranchId(item) === id);
      const expenseRow = expenses.find((item) => getBranchId(item) === id);
      const profitRow = profit.find((item) => getBranchId(item) === id);

      return {
        branchId: id,
        branchName: getBranchName(branch),
        totalOrders: canViewSales
          ? getOrders(salesRow || branch)
          : getOrders(branch),
        totalSales: salesRow ? getSales(salesRow) : 0,
        totalExpenses: expenseRow ? getExpenses(expenseRow) : 0,
        netProfit: profitRow ? getProfit(profitRow) : 0,
      };
    });
  }, [overview, sales, expenses, profit, canViewSales]);

  const activeBranch = useMemo(
    () => branchRows.find((branch) => branch.branchId === selectedBranchId) || null,
    [branchRows, selectedBranchId],
  );

  const comparisonMetrics = [
    ...(canViewSales ? [{ value: "sales", label: "Sales", key: "totalSales", format: formatCurrency }] : []),
    { value: "orders", label: "Orders", key: "totalOrders", format: (value) => toNumber(value).toLocaleString("en-IN") },
    ...(canViewExpenses ? [{ value: "expenses", label: "Expenses", key: "totalExpenses", format: formatCurrency }] : []),
    ...(canViewProfit ? [{ value: "profit", label: "Net Profit", key: "netProfit", format: formatCurrency }] : []),
  ];

  const currentMetric = comparisonMetrics.find((metric) => metric.value === comparisonMetric) || comparisonMetrics[0];

  const applyPeriod = (nextPeriod) => {
    setPeriod(nextPeriod);

    if (nextPeriod === "custom") return;

    const nextRange = getRange(nextPeriod);
    setDateRange(nextRange);
  };

  const applyCustomRange = () => {
    if (!customFrom || !customTo) {
      setError("Please select both dates.");
      return;
    }

    if (customFrom > customTo) {
      setError("Start date cannot be after end date.");
      return;
    }

    setError("");
    setDateRange({ from: customFrom, to: customTo });
  };

  const openBranch = async (branch) => {
    if (!canViewDetails) return;

    setSelectedBranch(branch);
    setBranchDetails(null);

    try {
      setDetailsLoading(true);
      const response = await api.get(
        `/branch-analysis/branches/${branch.branchId}`,
        { params: dateRange },
      );
      setBranchDetails(unwrap(response));
    } catch (err) {
      console.error("Branch details loading error:", err);
      setBranchDetails({ error: err.response?.data?.message || "Unable to load branch details." });
    } finally {
      setDetailsLoading(false);
    }
  };

  const closeDetails = () => {
    setSelectedBranch(null);
    setBranchDetails(null);
  };

  if (loading && !overview) {
    return (
      <div className="ba-state">
        <RefreshCw className="ba-spin" size={24} />
        <p>Loading branch performance...</p>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="ba-state ba-error">
        <p>{error}</p>
        <button onClick={() => loadData(dateRange)}>Retry</button>
      </div>
    );
  }

  const chartData = branchRows.map((branch) => ({
    name: branch.branchName,
    totalSales: branch.totalSales,
    totalOrders: branch.totalOrders,
    totalExpenses: branch.totalExpenses,
    netProfit: branch.netProfit,
  }));

  return (
    <div className="branch-analysis">
      <div className="ba-heading">
        <div>
          <span className="ba-eyebrow">BUSINESS PERFORMANCE</span>
          <h1>Branch Analysis</h1>
          <p>Compare performance across your restaurant branches.</p>
        </div>

        <button
          className="ba-refresh"
          onClick={() => loadData(dateRange)}
          disabled={loading}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <div className="ba-filter-panel">
        <div className="ba-periods">
          {[
            ["today", "Today"],
            ["yesterday", "Yesterday"],
            ["week", "This Week"],
            ["month", "This Month"],
            ["custom", "Custom"],
          ].map(([value, label]) => (
            <button
              key={value}
              className={period === value ? "active" : ""}
              onClick={() => applyPeriod(value)}
            >
              {label}
            </button>
          ))}
        </div>

        {period === "custom" && (
          <div className="ba-custom-dates">
            <input
              type="date"
              value={customFrom}
              max={customTo || today()}
              onChange={(event) => setCustomFrom(event.target.value)}
            />
            <span>to</span>
            <input
              type="date"
              value={customTo}
              min={customFrom || undefined}
              max={today()}
              onChange={(event) => setCustomTo(event.target.value)}
            />
            <button onClick={applyCustomRange}>Apply</button>
          </div>
        )}
      </div>

      {error && <div className="ba-inline-error">{error}</div>}

      <section className="ba-branch-selector-panel">
        <div>
          <label htmlFor="ba-branch-select">Analyse branch</label>
          <p>Select one branch for its performance, or compare all accessible branches.</p>
        </div>
        <select
          id="ba-branch-select"
          value={selectedBranchId}
          onChange={(event) => setSelectedBranchId(event.target.value)}
        >
          <option value="all">All Branches — Comparison</option>
          {branchRows.map((branch) => (
            <option key={branch.branchId} value={branch.branchId}>{branch.branchName}</option>
          ))}
        </select>
      </section>

      {selectedBranchId !== "all" && activeBranch && (
        <>
          <div className="ba-selected-branch-title">
            <div>
              <span className="ba-eyebrow">INDIVIDUAL BRANCH PERFORMANCE</span>
              <h2>{activeBranch.branchName}</h2>
              <p>Performance for the selected date range.</p>
            </div>
          </div>
          <section className="ba-stat-grid">
            <article className="ba-stat-card">
              <div className="ba-stat-icon blue"><ShoppingCart size={20} /></div>
              <span>Total Orders</span>
              <strong>{activeBranch.totalOrders.toLocaleString("en-IN")}</strong>
              <small>Orders for this branch</small>
            </article>
            {canViewSales && <article className="ba-stat-card">
              <div className="ba-stat-icon green"><IndianRupee size={20} /></div>
              <span>Total Sales</span>
              <strong>{formatCurrency(activeBranch.totalSales)}</strong>
              <small>Sales for this branch</small>
            </article>}
            {canViewExpenses && <article className="ba-stat-card">
              <div className="ba-stat-icon orange"><Wallet size={20} /></div>
              <span>Total Expenses</span>
              <strong>{formatCurrency(activeBranch.totalExpenses)}</strong>
              <small>Posted expenses</small>
            </article>}
            {canViewProfit && <article className="ba-stat-card">
              <div className="ba-stat-icon teal"><TrendingUp size={20} /></div>
              <span>Net Profit</span>
              <strong>{formatCurrency(activeBranch.netProfit)}</strong>
              <small>Based on accounting entries</small>
            </article>}
          </section>
          {canViewDetails && <section className="ba-panel ba-individual-actions">
            <div>
              <h2>{activeBranch.branchName} details</h2>
              <p>Open the detailed branch summary.</p>
            </div>
            <button className="ba-view-button" onClick={() => openBranch(activeBranch)}>
              <Eye size={15} /> View Details
            </button>
          </section>}
        </>
      )}

      <section className="ba-panel">
        {selectedBranchId === "all" ? (
          <>
            <div className="ba-panel-heading ba-comparison-heading">
              <div>
                <h2>Branch Performance Comparison</h2>
                <p>Compare each accessible branch for the selected date range.</p>
              </div>
              {comparisonMetrics.length > 0 && <select
                aria-label="Comparison metric"
                value={currentMetric?.value || "orders"}
                onChange={(event) => setComparisonMetric(event.target.value)}
              >
                {comparisonMetrics.map((metric) => <option key={metric.value} value={metric.value}>{metric.label}</option>)}
              </select>}
            </div>

            <div className="ba-chart">
              <ResponsiveContainer width="100%" height={290}>
                <BarChart data={chartData} margin={{ top: 10, right: 15, left: 5, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" />
                  <YAxis tickFormatter={(value) => currentMetric?.value === "orders" ? value : `₹${value}`} />
                  <Tooltip formatter={(value) => currentMetric?.format(value)} />
                  {currentMetric && <Bar dataKey={currentMetric.key} name={currentMetric.label} fill="#15945b" radius={[6, 6, 0, 0]} />}
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="ba-table-wrap">
          <table className="ba-table">
            <thead>
              <tr>
                <th>Branch</th>
                {canViewSales && <th>Sales</th>}
                <th>Orders</th>
                {canViewExpenses && <th>Expenses</th>}
                {canViewProfit && <th>Net Profit</th>}
                {canViewDetails && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {branchRows.length ? (
                branchRows.map((branch) => (
                  <tr key={branch.branchId}>
                    <td>
                      <div className="ba-branch-name">
                        <span className="ba-branch-avatar"><Building2 size={17} /></span>
                        <strong>{branch.branchName}</strong>
                      </div>
                    </td>
                    {canViewSales && <td>{formatCurrency(branch.totalSales)}</td>}
                    <td>{branch.totalOrders.toLocaleString("en-IN")}</td>
                    {canViewExpenses && <td>{formatCurrency(branch.totalExpenses)}</td>}
                    {canViewProfit && <td>{formatCurrency(branch.netProfit)}</td>}
                    {canViewDetails && (
                      <td>
                        <button className="ba-view-button" onClick={() => openBranch(branch)}>
                          <Eye size={15} /> View
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="ba-empty">No branch data found.</td>
                </tr>
              )}
            </tbody>
          </table>
            </div>
          </>
        ) : (
          <div className="ba-individual-note">
            Showing only {activeBranch?.branchName || "the selected branch"}. Choose “All Branches — Comparison” above to compare branches.
          </div>
        )}
      </section>

      <section className="ba-master-grid">
        <div className="ba-panel ba-master-panel">
          <div className="ba-panel-heading">
            <div>
              <h2>Daily Sales Trend</h2>
              <p>Sales and order movement across accessible branches.</p>
            </div>
          </div>
          {masterError ? (
            <div className="ba-inline-error">{masterError}</div>
          ) : (masterAnalysis?.dailySales || []).length ? (
            <div className="ba-chart">
              <ResponsiveContainer width="100%" height={290}>
                <LineChart data={(masterAnalysis.dailySales || [])
                  .filter((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId)
                  .map((row) => ({
                    ...row,
                    dateLabel: new Date(row.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
                  }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="dateLabel" />
                  <YAxis />
                  <Tooltip formatter={(value) => formatCurrency(value)} />
                  <Legend />
                  <Line type="monotone" dataKey="totalSales" name="Sales" stroke="#15945b" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <div className="ba-empty">No daily sales data for this date range.</div>}
        </div>

        <div className="ba-panel ba-master-panel">
          <div className="ba-panel-heading">
            <div>
              <h2>Order Status Breakdown</h2>
              <p>Order counts by status.</p>
            </div>
          </div>
          <div className="ba-table-wrap">
            <table className="ba-table">
              <thead><tr><th>Branch</th><th>Status</th><th>Orders</th></tr></thead>
              <tbody>
                {(masterAnalysis?.orderStatuses || [])
                  .filter((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId)
                  .map((row, index) => (
                    <tr key={`${row.branchId}-${row.status}-${index}`}>
                      <td>{row.branchName}</td><td>{row.status}</td><td>{toNumber(row.count).toLocaleString("en-IN")}</td>
                    </tr>
                  ))}
                {!(masterAnalysis?.orderStatuses || []).some((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId) &&
                  <tr><td colSpan={3} className="ba-empty">No order status data.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ba-panel ba-master-panel">
          <div className="ba-panel-heading">
            <div>
              <h2>Order Type Analysis</h2>
              <p>Orders and sales by service type.</p>
            </div>
          </div>
          <div className="ba-table-wrap">
            <table className="ba-table">
              <thead><tr><th>Branch</th><th>Order Type</th><th>Orders</th><th>Sales</th></tr></thead>
              <tbody>
                {(masterAnalysis?.orderTypes || [])
                  .filter((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId)
                  .map((row, index) => (
                    <tr key={`${row.branchId}-${row.orderType}-${index}`}>
                      <td>{row.branchName}</td><td>{row.orderType || "Not specified"}</td>
                      <td>{toNumber(row.count).toLocaleString("en-IN")}</td><td>{formatCurrency(row.totalSales)}</td>
                    </tr>
                  ))}
                {!(masterAnalysis?.orderTypes || []).some((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId) &&
                  <tr><td colSpan={4} className="ba-empty">No order type data.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ba-panel ba-master-panel">
          <div className="ba-panel-heading">
            <div>
              <h2>Top-Selling Menu Items</h2>
              <p>Ranked by item revenue for the selected date range.</p>
            </div>
          </div>
          <div className="ba-table-wrap">
            <table className="ba-table">
              <thead><tr><th>Item</th><th>Category</th><th>Branch</th><th>Qty Sold</th><th>Revenue</th></tr></thead>
              <tbody>
                {(masterAnalysis?.topItems || [])
                  .filter((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId)
                  .slice(0, 10)
                  .map((row, index) => (
                    <tr key={`${row.branchId}-${row.menuItemId}-${index}`}>
                      <td><strong>{row.itemName}</strong></td><td>{row.categoryName || "Uncategorised"}</td>
                      <td>{row.branchName}</td><td>{toNumber(row.quantitySold).toLocaleString("en-IN")}</td>
                      <td>{formatCurrency(row.itemRevenue)}</td>
                    </tr>
                  ))}
                {!(masterAnalysis?.topItems || []).some((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId) &&
                  <tr><td colSpan={5} className="ba-empty">No menu item sales data.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ba-panel ba-master-panel">
          <div className="ba-panel-heading">
            <div>
              <h2>Purchase & Payables</h2>
              <p>Purchase totals and supplier balances. These are not accounting profit figures.</p>
            </div>
          </div>
          <div className="ba-table-wrap">
            <table className="ba-table">
              <thead><tr><th>Branch</th><th>Purchases</th><th>Received</th><th>Not Received</th><th>Paid</th><th>Balance Due</th></tr></thead>
              <tbody>
                {(masterAnalysis?.purchaseSummary || [])
                  .filter((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId)
                  .map((row) => (
                    <tr key={row.branchId}>
                      <td><strong>{row.branchName}</strong></td>
                      <td>{toNumber(row.purchaseCount).toLocaleString("en-IN")}</td>
                      <td>{formatCurrency(row.receivedPurchaseTotal)}</td>
                      <td>{formatCurrency(row.notReceivedPurchaseTotal)}</td>
                      <td>{formatCurrency(row.amountPaid)}</td>
                      <td>{formatCurrency(row.balanceDue)}</td>
                    </tr>
                  ))}
                {!(masterAnalysis?.purchaseSummary || []).some((row) => selectedBranchId === "all" || String(row.branchId) === selectedBranchId) &&
                  <tr><td colSpan={6} className="ba-empty">No purchase data for this date range.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {selectedBranch && (
        <div className="ba-modal-backdrop" onClick={closeDetails}>
          <section className="ba-modal" onClick={(event) => event.stopPropagation()}>
            <div className="ba-modal-heading">
              <div>
                <span className="ba-eyebrow">BRANCH DETAILS</span>
                <h2>{selectedBranch.branchName}</h2>
              </div>
              <button onClick={closeDetails} aria-label="Close details"><X size={20} /></button>
            </div>

            {detailsLoading ? (
              <p className="ba-modal-message">Loading branch details...</p>
            ) : branchDetails?.error ? (
              <p className="ba-inline-error">{branchDetails.error}</p>
            ) : (
              <div className="ba-detail-grid">
                <div><span>Orders</span><strong>{branchDetails?.totalOrders ?? selectedBranch.totalOrders}</strong></div>
                {canViewSales && <div><span>Sales</span><strong>{formatCurrency(branchDetails?.totalSales ?? selectedBranch.totalSales)}</strong></div>}
                {canViewExpenses && <div><span>Expenses</span><strong>{formatCurrency(branchDetails?.totalExpenses ?? selectedBranch.totalExpenses)}</strong></div>}
                {canViewProfit && <div><span>Net Profit</span><strong>{formatCurrency(branchDetails?.netProfit ?? selectedBranch.netProfit)}</strong></div>}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
