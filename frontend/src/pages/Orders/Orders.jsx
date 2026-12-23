import { useCallback, useEffect, useState } from "react";
import {
  Search,
  RefreshCw,
  Eye,
  ShoppingBag,
  Clock,
  CheckCircle2,
  XCircle,
  ChefHat,
  X,
  CalendarDays,
  Receipt,
  CreditCard,
} from "lucide-react";

import api from "../../services/api";
import InvoicePrint from "./InvoicePrint";
import "./Orders.css";

const statuses = [
  "ALL",
  "DRAFT",
  "PLACED",
  "PREPARING",
  "READY",
  "SERVED",
  "COMPLETED",
  "CANCELLED",
];

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(Number(amount) || 0);

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      });
};

const statusClass = (status) =>
  String(status || "")
    .toLowerCase()
    .replaceAll("_", "-");

function getArray(response, key) {
  const value = response?.data?.[key];
  return Array.isArray(value) ? value : [];
}

export default function Orders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [branchId, setBranchId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showInvoice, setShowInvoice] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [parcelQuantities, setParcelQuantities] = useState({});
  const [parcelSubmitting, setParcelSubmitting] = useState(false);
  const [parcelRequestCreated, setParcelRequestCreated] = useState(false);

  // LOAD ORDERS
  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const params = {};

      if (search.trim()) params.search = search.trim();
      if (status !== "ALL") params.status = status;
      if (branchId) params.branchId = branchId;
      if (from) params.from = from;
      if (to) params.to = to;

      const response = await api.get("/orders", { params });

      setOrders(getArray(response, "orders"));
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to load orders. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }, [search, status, branchId, from, to]);

  // AUTOMATICALLY LOAD WHEN FILTERS CHANGE
  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // LOAD ORDER DETAILS
  const loadOrderDetails = async (orderId) => {
    setDetailsLoading(true);
    setSelectedOrder(null);
    setError("");
    setParcelQuantities({});
    setParcelRequestCreated(false);

    try {
      const response = await api.get(`/pos/orders/${orderId}/invoice`);

      const invoice = response.data.invoice;

      setSelectedOrder(invoice);

      const initialQuantities = {};

      (invoice.items || []).forEach((item) => {
        initialQuantities[item.id] = 0;
      });

      setParcelQuantities(initialQuantities);
    } catch (err) {
      setError(
        err.response?.data?.message || "Unable to load invoice details.",
      );
    } finally {
      setDetailsLoading(false);
    }
  };

  // UPDATE ORDER STATUS
  const updateStatus = async (order, nextStatus) => {
    const confirmed = window.confirm(
      `Change order ${order.order_number} to ${nextStatus.replaceAll(
        "_",
        " ",
      )}?`,
    );

    if (!confirmed) return;

    setUpdatingId(order.id);
    setError("");
    setSuccess("");

    try {
      await api.patch(`/orders/${order.id}/status`, {
        order_status: nextStatus,
      });

      setSuccess(`Order ${order.order_number} updated successfully.`);

      await loadOrders();

      if (selectedOrder?.id === order.id) {
        await loadOrderDetails(order.id);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Unable to update order status.");
    } finally {
      setUpdatingId(null);
    }
  };

  const createParcelRequest = async () => {
    if (!selectedOrder) return;

    const items = Object.entries(parcelQuantities)
      .filter(([, quantity]) => Number(quantity) > 0)
      .map(([orderItemId, quantity]) => ({
        order_item_id: Number(orderItemId),
        packed_quantity: Number(quantity),
      }));

    if (items.length === 0) {
      setError("Please select at least one item for parcel.");
      return;
    }

    const confirmed = window.confirm(
      "Create a parcel request for the selected items?",
    );

    if (!confirmed) return;

    setParcelSubmitting(true);
    setError("");
    setSuccess("");

    try {
      await api.post(`/orders/${selectedOrder.id}/parcel`, {
        items,
        notes: "Customer requested remaining food to be packed.",
      });

      setParcelRequestCreated(true);

      setSuccess(
        `Parcel request created successfully for order ${selectedOrder.order_number}.`,
      );

      await loadOrders();
    } catch (err) {
      setError(
        err.response?.data?.message || "Unable to create parcel request.",
      );
    } finally {
      setParcelSubmitting(false);
    }
  };

  // SEARCH
  const handleSearch = (event) => {
    event.preventDefault();
    setSearch(searchInput);
  };

  // RESET FILTERS
  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatus("ALL");
    setBranchId("");
    setFrom("");
    setTo("");
  };

  // ORDER STATISTICS
  const totalOrders = orders.length;

  const preparingOrders = orders.filter(
    (order) => order.order_status === "PREPARING",
  ).length;

  const readyOrders = orders.filter(
    (order) => order.order_status === "READY",
  ).length;

  const completedOrders = orders.filter(
    (order) => order.order_status === "COMPLETED",
  ).length;

  // NEXT STATUS
  // NEXT STATUS
  const getNextStatus = (order) => {
    const currentStatus = order.order_status;
    const orderType = String(order.order_type || "").toUpperCase();

    if (currentStatus === "READY" && orderType === "DINE_IN") {
      return "SERVED";
    }

    if (currentStatus === "SERVED") {
      return "COMPLETED";
    }

    const transitions = {
      DRAFT: "PLACED",
      PLACED: "PREPARING",
      PREPARING: "READY",
      READY: "COMPLETED",
    };

    return transitions[currentStatus] || null;
  };

  return (
    <div className="orders-page">
      {/* PAGE HEADER */}
      <div className="orders-heading">
        <div className="orders-heading-left">
          <div>
            <span className="orders-eyebrow">RESTAURANT MANAGEMENT</span>

            <h1>Orders Management</h1>

            <p>Track orders, view billing details and manage order progress.</p>
          </div>
        </div>

        <button
          className="orders-refresh-btn"
          onClick={loadOrders}
          disabled={loading}
        >
          <RefreshCw size={17} />
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {/* ALERTS */}
      {error && <div className="orders-alert orders-alert-error">{error}</div>}

      {success && (
        <div className="orders-alert orders-alert-success">{success}</div>
      )}

      {/* STATISTICS */}
      <div className="orders-stats">
        <div className="orders-stat-card">
          <div className="orders-stat-icon purple">
            <ShoppingBag size={21} />
          </div>

          <div>
            <span>Total Orders</span>
            <strong>{totalOrders}</strong>
          </div>
        </div>

        <div className="orders-stat-card">
          <div className="orders-stat-icon orange">
            <ChefHat size={21} />
          </div>

          <div>
            <span>Preparing</span>
            <strong>{preparingOrders}</strong>
          </div>
        </div>

        <div className="orders-stat-card">
          <div className="orders-stat-icon blue">
            <Clock size={21} />
          </div>

          <div>
            <span>Ready</span>
            <strong>{readyOrders}</strong>
          </div>
        </div>

        <div className="orders-stat-card">
          <div className="orders-stat-icon green">
            <CheckCircle2 size={21} />
          </div>

          <div>
            <span>Completed</span>
            <strong>{completedOrders}</strong>
          </div>
        </div>
      </div>

      {/* FILTER PANEL */}
      <div className="orders-filter-panel">
        <form className="orders-search" onSubmit={handleSearch}>
          <Search size={18} />

          <input
            type="search"
            placeholder="Search order number, customer or phone..."
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />

          <button type="submit">Search</button>
        </form>

        <div className="orders-filter-row">
          {/* STATUS FILTER */}
          <label>
            Order Status
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              {statuses.map((item) => (
                <option key={item} value={item}>
                  {item === "ALL" ? "All Statuses" : item.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>

          {/* BRANCH FILTER */}
          <label>
            Branch ID
            <input
              type="number"
              min="1"
              placeholder="All branches"
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
            />
          </label>

          {/* FROM DATE */}
          <label>
            <span>
              <CalendarDays size={14} />
              From Date
            </span>

            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>

          {/* TO DATE */}
          <label>
            <span>
              <CalendarDays size={14} />
              To Date
            </span>

            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>

          {/* RESET */}
          <button
            type="button"
            className="orders-reset-btn"
            onClick={resetFilters}
          >
            Reset
          </button>
        </div>
      </div>

      {/* ORDERS TABLE */}
      <div className="orders-table-card">
        <div className="orders-table-heading">
          <div>
            <h2>All Orders</h2>
            <p>{orders.length} order(s) found</p>
          </div>
        </div>

        {loading ? (
          <div className="orders-loading">Loading orders...</div>
        ) : orders.length === 0 ? (
          <div className="orders-empty">
            <ShoppingBag size={38} />

            <h3>No orders found</h3>

            <p>
              Try changing your filters or create an order from POS Billing.
            </p>
          </div>
        ) : (
          <div className="orders-table-wrapper">
            <table className="orders-table">
              <thead>
                <tr>
                  <th>Order Details</th>
                  <th>Customer</th>
                  <th>Branch</th>
                  <th>Order Type</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.order_number}</strong>
                      <small>{formatDate(order.created_at)}</small>
                    </td>

                    <td>
                      <strong>
                        {order.customer_name || "Walk-in Customer"}
                      </strong>

                      <small>{order.customer_phone || "No phone"}</small>
                    </td>

                    <td>{order.branch_name || `Branch ${order.branch_id}`}</td>

                    <td>
                      {String(order.order_type || "—").replaceAll("_", " ")}
                    </td>

                    <td>{order.item_count ?? "—"}</td>

                    <td className="orders-amount">
                      {formatCurrency(order.grand_total)}
                    </td>

                    <td>
                      <span
                        className={`orders-payment ${statusClass(
                          order.payment_status,
                        )}`}
                      >
                        {order.payment_status || "—"}
                      </span>
                    </td>

                    <td>
                      <span
                        className={`orders-status ${statusClass(
                          order.order_status,
                        )}`}
                      >
                        {String(order.order_status || "—").replaceAll("_", " ")}
                      </span>
                    </td>

                    <td>
                      <button
                        className="orders-view-btn"
                        onClick={() => loadOrderDetails(order.id)}
                        title="View order"
                      >
                        <Eye size={17} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ORDER DETAILS MODAL */}
      {(detailsLoading || selectedOrder) && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedOrder(null);
            }
          }}
        >
          <div className="orders-modal">
            {/* MODAL HEADER */}
            <div className="orders-modal-header">
              <div>
                <span>ORDER DETAILS</span>

                <h2>{selectedOrder?.order_number || "Loading..."}</h2>
              </div>

              <button onClick={() => setSelectedOrder(null)} aria-label="Close">
                <X size={21} />
              </button>
            </div>

            {detailsLoading ? (
              <div className="orders-loading">Loading order details...</div>
            ) : (
              selectedOrder && (
                <div className="orders-modal-content">
                  {/* CUSTOMER AND ORDER INFORMATION */}
                  <div className="orders-detail-grid">
                    <div>
                      <span>Customer</span>
                      <strong>
                        {selectedOrder.customer_name || "Walk-in Customer"}
                      </strong>
                    </div>

                    <div>
                      <span>Phone</span>
                      <strong>{selectedOrder.customer_phone || "—"}</strong>
                    </div>

                    <div>
                      <span>Branch</span>
                      <strong>{selectedOrder.branch_name || "—"}</strong>
                    </div>

                    <div>
                      <span>Order Type</span>
                      <strong>
                        {String(selectedOrder.order_type || "—").replaceAll(
                          "_",
                          " ",
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Order Status</span>

                      <strong
                        className={`orders-status ${statusClass(
                          selectedOrder.order_status,
                        )}`}
                      >
                        {String(selectedOrder.order_status || "—").replaceAll(
                          "_",
                          " ",
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Payment Status</span>
                      <strong>{selectedOrder.payment_status || "—"}</strong>
                    </div>

                    <div>
                      <span>Created At</span>
                      <strong>{formatDate(selectedOrder.created_at)}</strong>
                    </div>

                    <div>
                      <span>Delivery Address</span>
                      <strong>{selectedOrder.delivery_address || "—"}</strong>
                    </div>
                  </div>

                  {/* ORDERED ITEMS */}
                  <div className="orders-detail-section">
                    <h3>
                      <Receipt size={17} />
                      Ordered Items
                    </h3>

                    <div className="orders-detail-table-wrapper">
                      <table className="orders-detail-table">
                        <thead>
                          <tr>
                            <th>Item</th>
                            <th>Ordered Qty</th>
                            <th>Price</th>
                            <th>GST</th>
                            <th>Total</th>

                            {selectedOrder.order_type === "DINE_IN" &&
                              selectedOrder.order_status === "SERVED" && (
                                <th>Parcel Qty</th>
                              )}
                          </tr>
                        </thead>

                        <tbody>
                          {(selectedOrder.items || []).map((item, index) => (
                            <tr key={item.id || index}>
                              <td>
                                <strong>{item.item_name}</strong>

                                {item.item_notes && (
                                  <small>{item.item_notes}</small>
                                )}
                              </td>

                              <td>{item.quantity}</td>

                              <td>{formatCurrency(item.unit_price)}</td>

                              <td>{Number(item.gst_rate || 0)}%</td>

                              <td>{formatCurrency(item.line_total)}</td>

                              {selectedOrder.order_type === "DINE_IN" &&
                                selectedOrder.order_status === "SERVED" && (
                                  <td>
                                    <input
                                      type="number"
                                      min="0"
                                      max={Number(item.quantity)}
                                      step="1"
                                      value={parcelQuantities[item.id] ?? 0}
                                      disabled={parcelRequestCreated}
                                      onChange={(event) => {
                                        const value = Math.max(
                                          0,
                                          Math.min(
                                            Number(item.quantity),
                                            Number(event.target.value) || 0,
                                          ),
                                        );

                                        setParcelQuantities((previous) => ({
                                          ...previous,
                                          [item.id]: value,
                                        }));
                                      }}
                                      style={{
                                        width: "75px",
                                        padding: "7px",
                                        border: "1px solid #d1d5db",
                                        borderRadius: "6px",
                                      }}
                                    />
                                  </td>
                                )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* PARCEL CONVERSION */}
                  {selectedOrder.order_type === "DINE_IN" &&
                    selectedOrder.order_status === "SERVED" && (
                      <div
                        className="orders-detail-section"
                        style={{
                          marginTop: "20px",
                          padding: "16px",
                          border: "1px solid #e5e7eb",
                          borderRadius: "10px",
                        }}
                      >
                        <h3>
                          <ShoppingBag size={17} />
                          Convert Remaining Food to Parcel
                        </h3>

                        <p>
                          Select the quantities the customer wants packed. The
                          original order and payment records will remain
                          unchanged.
                        </p>

                        <button
                          type="button"
                          className="orders-next-status-btn"
                          disabled={parcelSubmitting || parcelRequestCreated}
                          onClick={createParcelRequest}
                        >
                          {parcelSubmitting
                            ? "Creating Parcel Request..."
                            : parcelRequestCreated
                              ? "Parcel Request Created"
                              : "Create Parcel Request"}
                        </button>
                      </div>
                    )}

                  {/* BILL SUMMARY */}
                  <div className="orders-bill-summary">
                    <div>
                      <span>Subtotal</span>
                      <strong>{formatCurrency(selectedOrder.subtotal)}</strong>
                    </div>

                    <div>
                      <span>Discount</span>
                      <strong>
                        {formatCurrency(selectedOrder.discount_amount)}
                      </strong>
                    </div>

                    <div>
                      <span>Tax</span>
                      <strong>
                        {formatCurrency(selectedOrder.tax_amount)}
                      </strong>
                    </div>

                    <div className="grand-total">
                      <span>Grand Total</span>
                      <strong>
                        {formatCurrency(selectedOrder.grand_total)}
                      </strong>
                    </div>

                    <div>
                      <span>Amount Paid</span>
                      <strong>
                        {formatCurrency(selectedOrder.amount_paid)}
                      </strong>
                    </div>

                    <div>
                      <span>Balance Due</span>
                      <strong>
                        {formatCurrency(selectedOrder.balance_due)}
                      </strong>
                    </div>
                  </div>

                  {/* PAYMENTS */}
                  <div className="orders-detail-section">
                    <h3>
                      <CreditCard size={17} />
                      Payments
                    </h3>

                    {(selectedOrder.payments || []).length === 0 ? (
                      <p className="orders-no-payments">
                        No payment records found.
                      </p>
                    ) : (
                      <div className="orders-payment-list">
                        {selectedOrder.payments.map((payment, index) => (
                          <div key={payment.id || index}>
                            <span>
                              {payment.payment_method} ·{" "}
                              {payment.payment_status}
                            </span>

                            <strong>{formatCurrency(payment.amount)}</strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* ORDER NOTES */}
                  {selectedOrder.notes && (
                    <div className="orders-notes">
                      <strong>Order Notes</strong>
                      <p>{selectedOrder.notes}</p>
                    </div>
                  )}

                  {/* MODAL ACTIONS */}
                  <div className="orders-modal-actions">
                    <button
                      type="button"
                      className="orders-next-status-btn"
                      onClick={() => setShowInvoice(true)}
                    >
                      <Receipt size={16} />
                      Print Invoice
                    </button>

                    {getNextStatus(selectedOrder) && (
                      <button
                        className="orders-next-status-btn"
                        disabled={updatingId === selectedOrder.id}
                        onClick={() =>
                          updateStatus(
                            selectedOrder,
                            getNextStatus(selectedOrder),
                          )
                        }
                      >
                        {updatingId === selectedOrder.id
                          ? "Updating..."
                          : `Move to ${getNextStatus(selectedOrder).replaceAll("_", " ")}`}
                      </button>
                    )}

                    {!["COMPLETED", "CANCELLED"].includes(
                      selectedOrder.order_status,
                    ) && (
                      <button
                        className="orders-cancel-btn"
                        disabled={updatingId === selectedOrder.id}
                        onClick={() => updateStatus(selectedOrder, "CANCELLED")}
                      >
                        <XCircle size={16} />
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* INVOICE PRINT */}
      {showInvoice && selectedOrder && (
        <InvoicePrint
          invoice={selectedOrder}
          onClose={() => setShowInvoice(false)}
        />
      )}
    </div>
  );
}
