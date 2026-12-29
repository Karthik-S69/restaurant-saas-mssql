
import React, { useCallback, useEffect, useState } from "react";
import {
  ChefHat,
  Clock,
  CheckCircle,
  RefreshCw,
  Utensils,
  AlertCircle,
  Play,
  Check,
  LoaderCircle,
} from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import "./Kitchen.css";

const formatTime = (date) => {
  if (!date) return "--";
  return new Date(date).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatElapsed = (date) => {
  if (!date) return "";
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(date).getTime()) / 60000)
  );

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m ago`;
};

function Kitchen() {
  const { activeBranch } = useAuth();
  const activeBranchId = activeBranch?.branch_id ?? null;
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [error, setError] = useState("");

  const loadKitchenOrders = useCallback(async (showLoader = false) => {
    try {
      if (showLoader) setLoading(true);
      else setRefreshing(true);

      setError("");

      const response = await api.get("/orders");
      const allOrders = response.data.orders || [];

      const kitchenOrders = allOrders.filter((order) =>
        ["PLACED", "PREPARING", "READY"].includes(order.order_status)
      );

      const detailedOrders = await Promise.all(
        kitchenOrders.map(async (order) => {
          try {
            const detailResponse = await api.get(`/orders/${order.id}`);
            return {
              ...order,
              items: detailResponse.data.order?.items || [],
              notes:
                detailResponse.data.order?.notes ||
                order.notes ||
                "",
            };
          } catch {
            return { ...order, items: [] };
          }
        })
      );

      setOrders(detailedOrders);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to load kitchen orders. Please try again."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    if (!activeBranchId) {
      setOrders([]);
      setLoading(false);
      return undefined;
    }

    loadKitchenOrders(true);

    const interval = setInterval(() => {
      loadKitchenOrders(false);
    }, 15000);

    return () => clearInterval(interval);
  }, [activeBranchId, loadKitchenOrders]);

  const updateStatus = async (order, newStatus) => {
    try {
      setUpdatingId(order.id);
      setError("");

      await api.patch(`/orders/${order.id}/status`, {
        order_status: newStatus,
      });

      await loadKitchenOrders(false);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to update order status."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const newOrders = orders.filter(
    (order) => order.order_status === "PLACED"
  );

  const preparingOrders = orders.filter(
    (order) => order.order_status === "PREPARING"
  );

  const readyOrders = orders.filter(
    (order) => order.order_status === "READY"
  );

  const renderOrderCard = (order) => {
    const isUpdating = updatingId === order.id;

    return (
      <article className="kds-order-card" key={order.id}>
        <div className="kds-card-top">
          <div>
            <span className="kds-order-label">ORDER</span>
            <h3>{order.order_number}</h3>
          </div>

          <span className={`kds-type-badge ${order.order_type?.toLowerCase()}`}>
            {order.order_type || "DINE_IN"}
          </span>
        </div>

        <div className="kds-order-meta">
          <span>
            <Clock size={14} />
            {formatTime(order.placed_at || order.created_at)}
          </span>
          <span>{formatElapsed(order.placed_at || order.created_at)}</span>
        </div>

        <div className="kds-items">
          <h4>
            <Utensils size={15} />
            Order Items
          </h4>

          {order.items.length > 0 ? (
            order.items.map((item) => (
              <div className="kds-item-row" key={item.id}>
                <div>
                  <span className="kds-item-name">{item.item_name}</span>
                  {item.item_notes && (
                    <small>{item.item_notes}</small>
                  )}
                </div>
                <strong>× {Number(item.quantity)}</strong>
              </div>
            ))
          ) : (
            <p className="kds-no-items">Item details unavailable</p>
          )}
        </div>

        {order.notes && (
          <div className="kds-special-notes">
            <AlertCircle size={15} />
            <span>{order.notes}</span>
          </div>
        )}

        <div className="kds-card-footer">
          {order.order_status === "PLACED" && (
            <button
              className="kds-action-btn kds-start-btn"
              disabled={isUpdating}
              onClick={() => updateStatus(order, "PREPARING")}
            >
              {isUpdating ? (
                <LoaderCircle size={17} className="kds-spin" />
              ) : (
                <Play size={17} />
              )}
              Start Preparing
            </button>
          )}

          {order.order_status === "PREPARING" && (
            <button
              className="kds-action-btn kds-ready-btn"
              disabled={isUpdating}
              onClick={() => updateStatus(order, "READY")}
            >
              {isUpdating ? (
                <LoaderCircle size={17} className="kds-spin" />
              ) : (
                <Check size={17} />
              )}
              Mark as Ready
            </button>
          )}

          {order.order_status === "READY" && (
            <div className="kds-ready-message">
              <CheckCircle size={17} />
              Ready for serving
            </div>
          )}
        </div>
      </article>
    );
  };

  const renderColumn = (title, icon, list, className, emptyText) => (
    <section className={`kds-column ${className}`}>
      <div className="kds-column-header">
        <div>
          {icon}
          <h2>{title}</h2>
        </div>
        <span className="kds-count">{list.length}</span>
      </div>

      <div className="kds-column-content">
        {list.length > 0 ? (
          list.map(renderOrderCard)
        ) : (
          <div className="kds-empty">
            <Utensils size={26} />
            <p>{emptyText}</p>
          </div>
        )}
      </div>
    </section>
  );

  if (loading) {
    return (
      <div className="kds-loading">
        <LoaderCircle size={35} className="kds-spin" />
        <p>Loading kitchen orders...</p>
      </div>
    );
  }

  return (
    <main className="kds-page">
      <header className="kds-header">
        <div>
          <div className="kds-heading">
            <ChefHat size={30} />
            <h1>Kitchen Display</h1>
          </div>
          <p>Manage incoming orders and track food preparation.</p>
        </div>

        <button
          className="kds-refresh-btn"
          onClick={() => loadKitchenOrders(false)}
          disabled={refreshing}
        >
          <RefreshCw
            size={17}
            className={refreshing ? "kds-spin" : ""}
          />
          Refresh
        </button>
      </header>

      {error && (
        <div className="kds-error">
          <AlertCircle size={18} />
          {error}
        </div>
      )}

      <div className="kds-summary">
        <div>
          <span>New Orders</span>
          <strong>{newOrders.length}</strong>
        </div>
        <div>
          <span>Preparing</span>
          <strong>{preparingOrders.length}</strong>
        </div>
        <div>
          <span>Ready</span>
          <strong>{readyOrders.length}</strong>
        </div>
      </div>

      <div className="kds-board">
        {renderColumn(
          "New Orders",
          <Clock size={19} />,
          newOrders,
          "kds-new-column",
          "No new orders"
        )}

        {renderColumn(
          "Preparing",
          <ChefHat size={19} />,
          preparingOrders,
          "kds-preparing-column",
          "Nothing being prepared"
        )}

        {renderColumn(
          "Ready",
          <CheckCircle size={19} />,
          readyOrders,
          "kds-ready-column",
          "No orders ready yet"
        )}
      </div>

      <p className="kds-auto-refresh">
        <RefreshCw size={13} />
        Automatically refreshes every 15 seconds
      </p>
    </main>
  );
}

export default Kitchen;
