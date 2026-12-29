import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  Search,
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  Utensils,
  RefreshCw,
  CreditCard,
  Banknote,
  Smartphone,
  Receipt,
  CheckCircle2,
  X,
  Printer,
  ArrowLeft,
} from "lucide-react";

import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import "./POS.css";

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(Number(amount) || 0);

const getArray = (response, key) => {
  const value = response?.data?.[key];
  return Array.isArray(value) ? value : [];
};

const loadRazorpayCheckout = () =>
  new Promise((resolve, reject) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const existingScript = document.querySelector(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );

    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(true), { once: true });
      existingScript.addEventListener(
        "error",
        () => reject(new Error("Unable to load Razorpay Checkout.")),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => reject(new Error("Unable to load Razorpay Checkout."));
    document.body.appendChild(script);
  });

// Format SQL Server local date/time text without converting it through UTC.
// Expected input: "2026-12-08 11:55:34" (created_at_local / placed_at_local).
const formatSqlLocalDateTime = (value) => {
  if (!value) return "—";

  const match = String(value).match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/
  );

  if (!match) return String(value);

  const [, year, month, day, hour, minute, second = "00"] = match;
  const hourNumber = Number(hour);
  const displayHour = String(hourNumber % 12 || 12).padStart(2, "0");
  const period = hourNumber >= 12 ? "PM" : "AM";

  return `${day}/${month}/${year}, ${displayHour}:${minute}:${second} ${period}`;
};

function POS() {
  const navigate = useNavigate();
  const { activeBranch } = useAuth();

  const [branchId, setBranchId] = useState("");
  const [branch, setBranch] = useState(null);

  // Dining table selection for dine-in orders
  const [tables, setTables] = useState([]);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [tablesLoading, setTablesLoading] = useState(false);

  const [categories, setCategories] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [cart, setCart] = useState([]);

  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [foodFilter, setFoodFilter] = useState("ALL");

  const [orderType, setOrderType] = useState("TAKEAWAY");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");

  const [discount, setDiscount] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentAmount, setPaymentAmount] = useState("");
  // Development-only card payment simulator state
  const [pendingCardOrder, setPendingCardOrder] = useState(null);
  const [cardProcessing, setCardProcessing] = useState(false);
  const [cardResult, setCardResult] = useState(null);

  // Development-only UPI payment simulator state
  const [pendingUpiTestOrder, setPendingUpiTestOrder] = useState(null);
  const [upiTestProcessing, setUpiTestProcessing] = useState(false);
  const [upiTestResult, setUpiTestResult] = useState(null);

  // Razorpay online payment state (separate from the local card simulator).
  const [pendingRazorpayOrder, setPendingRazorpayOrder] = useState(null);
  const [razorpayProcessing, setRazorpayProcessing] = useState(false);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [completedOrder, setCompletedOrder] = useState(null);
  const [invoiceData, setInvoiceData] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState("");

  // Load menu for the selected branch
  const loadMenu = async (selectedBranchId = branchId) => {
    if (!selectedBranchId) return;

    setLoading(true);
    setError("");

    try {
      const response = await api.get(
        `/pos/menu?branchId=${encodeURIComponent(selectedBranchId)}`,
      );

      setBranch(response.data?.branch || null);
      setCategories(getArray(response, "categories"));
      setMenuItems(getArray(response, "items"));
    } catch (err) {
      console.error("POS menu loading error:", err);
      setError(
        err.response?.data?.message ||
          "Unable to load the menu. Please try again.",
      );
      setCategories([]);
      setMenuItems([]);
    } finally {
      setLoading(false);
    }
  };

  // Load active dining tables for the selected branch
  const loadTables = async (selectedBranchId = branchId) => {
    if (!selectedBranchId) {
      setTables([]);
      return;
    }

    setTablesLoading(true);

    try {
      const response = await api.get("/tables", {
        params: { branchId: selectedBranchId },
      });

      setTables(getArray(response, "tables"));
    } catch (err) {
      console.error("Dining table loading error:", err);
      setTables([]);
      setError(
        err.response?.data?.message ||
          "Unable to load dining tables. Please try again.",
      );
    } finally {
      setTablesLoading(false);
    }
  };

  // POS always follows the branch selected in the application header.
  useEffect(() => {
    const selectedId = activeBranch?.branch_id;
    if (!selectedId) {
      setBranchId("");
      setBranch(null);
      setMenuItems([]);
      setCategories([]);
      setTables([]);
      setCart([]);
      setSelectedTableId("");
      return;
    }

    const id = String(selectedId);
    setBranchId(id);
    setCart([]);
    setSelectedTableId("");
    loadMenu(id);
    loadTables(id);
  }, [activeBranch?.branch_id]);

  const filteredItems = useMemo(() => {
    return menuItems.filter((item) => {
      const itemName = (item.item_name || "").toLowerCase();
      const description = (item.description || "").toLowerCase();
      const searchText = search.toLowerCase();

      const matchesSearch =
        itemName.includes(searchText) || description.includes(searchText);

      const matchesCategory =
        activeCategory === "all" ||
        String(item.category_id) === String(activeCategory);

      const matchesFood = foodFilter === "ALL" || item.food_type === foodFilter;

      return matchesSearch && matchesCategory && matchesFood;
    });
  }, [menuItems, search, activeCategory, foodFilter]);

  const paymentPending = Boolean(
    pendingCardOrder || pendingRazorpayOrder || pendingUpiTestOrder,
  );

  const addToCart = (item) => {
    if (paymentPending) return;

    setCart((currentCart) => {
      const existing = currentCart.find(
        (cartItem) => cartItem.menu_item_id === item.id,
      );

      if (existing) {
        return currentCart.map((cartItem) =>
          cartItem.menu_item_id === item.id
            ? { ...cartItem, quantity: cartItem.quantity + 1 }
            : cartItem,
        );
      }

      return [
        ...currentCart,
        {
          menu_item_id: item.id,
          item_name: item.item_name,
          food_type: item.food_type,
          price: Number(item.price),
          gst_rate: Number(item.gst_rate || 0),
          quantity: 1,
        },
      ];
    });

    setSuccess("");
  };

  const updateQuantity = (itemId, change) => {
    if (paymentPending) return;

    setCart((currentCart) =>
      currentCart
        .map((item) =>
          item.menu_item_id === itemId
            ? {
                ...item,
                quantity: Math.max(0, item.quantity + change),
              }
            : item,
        )
        .filter((item) => item.quantity > 0),
    );
  };

  const removeFromCart = (itemId) => {
    if (paymentPending) return;

    setCart((currentCart) =>
      currentCart.filter((item) => item.menu_item_id !== itemId),
    );
  };

  const subtotal = useMemo(
    () => cart.reduce((total, item) => total + item.price * item.quantity, 0),
    [cart],
  );

  const discountAmount = Math.min(subtotal, Math.max(0, Number(discount) || 0));

  // Allocate discount proportionally across items before GST.
  const taxAmount = useMemo(() => {
    if (subtotal <= 0) return 0;

    const totalPaise = Math.round(subtotal * 100);
    const discountPaise = Math.round(discountAmount * 100);

    let allocatedDiscount = 0;

    return cart.reduce((totalTax, item, index) => {
      const linePaise = Math.round(item.price * item.quantity * 100);

      const lineDiscount =
        index === cart.length - 1
          ? discountPaise - allocatedDiscount
          : Math.round((discountPaise * linePaise) / totalPaise);

      allocatedDiscount += lineDiscount;

      const taxablePaise = Math.max(0, linePaise - lineDiscount);

      const itemTaxPaise = Math.round((taxablePaise * item.gst_rate) / 100);

      return totalTax + itemTaxPaise / 100;
    }, 0);
  }, [cart, subtotal, discountAmount]);

  const grandTotal = Math.max(
    0,
    Math.round((subtotal - discountAmount + taxAmount) * 100) / 100,
  );

  // Keep the payment input synchronized with the current cart total.
  // When the cart or discount changes, default to the full amount due.
  useEffect(() => {
    setPaymentAmount(grandTotal > 0 ? grandTotal.toFixed(2) : "");
  }, [grandTotal]);

  const itemCount = cart.reduce((total, item) => total + item.quantity, 0);

  const changePaymentMethod = (method) => {
    if (paymentPending) return;
    setPaymentMethod(method);
  };

  const changeOrderType = (type) => {
    if (paymentPending) return;
    setOrderType(type);
    setSelectedTableId("");
    setError("");
  };

  const availableTables = tables.filter(
    (table) => table.status === "AVAILABLE" && Number(table.is_active) !== 0,
  );

  const selectedTable = tables.find(
    (table) => String(table.id) === String(selectedTableId),
  );

  const clearCart = () => {
    if (paymentPending) return;
    setCart([]);
    setDiscount("0");
    setPaymentAmount("");
    setCustomerName("");
    setCustomerPhone("");
    setDeliveryAddress("");
    setSuccess("");
    setError("");
  };

  const handleCreateOrder = async () => {
    setError("");
    setSuccess("");

    if (!branchId) {
      setError("Please select a branch.");
      return;
    }

    if (cart.length === 0) {
      setError("Please add at least one item to the cart.");
      return;
    }

    if (orderType === "DELIVERY" && !deliveryAddress.trim()) {
      setError("Please enter the delivery address.");
      return;
    }

    if (orderType === "DINE_IN" && !selectedTableId) {
      setError("Please select an available dining table.");
      return;
    }

    const amountToPay = Number(paymentAmount || grandTotal);

    if (!Number.isFinite(amountToPay) || amountToPay < 0) {
      setError("Please enter a valid payment amount.");
      return;
    }

    if (amountToPay > grandTotal + 0.001) {
      setError("Payment amount cannot exceed the order total.");
      return;
    }

    if (
      paymentMethod === "CARD" ||
      paymentMethod === "RAZORPAY" ||
      paymentMethod === "UPI" ||
      paymentMethod === "UPI_TEST"
    ) {
      if (amountToPay <= 0) {
        setError("Enter a valid payment amount.");
        return;
      }

      if (Math.round(amountToPay * 100) !== Math.round(grandTotal * 100)) {
        setError(
          `Payment must match the full bill amount of ${formatCurrency(grandTotal)}.`,
        );
        return;
      }
    }

    if (paymentPending) {
      setError("Complete the pending payment before creating another order.");
      return;
    }

    setSubmitting(true);

    try {
      const orderBody = {
        branch_id: Number(branchId),
        table_id: orderType === "DINE_IN" ? Number(selectedTableId) : null,
        order_type: orderType,
        customer_name: customerName.trim() || null,
        customer_phone: customerPhone.trim() || null,
        delivery_address:
          orderType === "DELIVERY" ? deliveryAddress.trim() : null,
        discount_amount: discountAmount,
        items: cart.map((item) => ({
          menu_item_id: item.menu_item_id,
          quantity: item.quantity,
        })),
        // Card, UPI test simulator, and Razorpay orders are created unpaid.
        // Payment is recorded only after the respective confirmation.
        payments:
          paymentMethod === "CARD" ||
          paymentMethod === "UPI_TEST" ||
          paymentMethod === "RAZORPAY" ||
          paymentMethod === "UPI"
            ? []
            : amountToPay > 0
              ? [
                  {
                    payment_method: paymentMethod,
                    amount: amountToPay,
                  },
                ]
              : [],
      };

      const response = await api.post("/pos/orders", orderBody);

      if (!response.data?.success) {
        throw new Error(
          response.data?.message || "Unable to create the order.",
        );
      }

      const createdOrder = response.data.order || response.data;
      const createdOrderId = createdOrder.id || createdOrder.order?.id;

      if (paymentMethod === "RAZORPAY" || paymentMethod === "UPI") {
        if (!createdOrderId) {
          throw new Error("Order ID was not returned by the server.");
        }

        const razorpayPending = {
          id: createdOrderId,
          amount: amountToPay,
          order: createdOrder,
          table_number: selectedTable?.table_number || null,
          paymentMethod,
        };
        setPendingRazorpayOrder(razorpayPending);
        setSuccess(
          paymentMethod === "UPI"
            ? "Order created as unpaid. Continue to Razorpay UPI payment."
            : "Order created as unpaid. Continue to Razorpay to collect payment.",
        );
        // Open Checkout only after the unpaid POS order has been saved.
        await handleRazorpayPayment(razorpayPending);
        return;
      }

      if (paymentMethod === "CARD") {
        if (!createdOrderId) {
          throw new Error("Order ID was not returned by the server.");
        }

        setPendingCardOrder({
          id: createdOrderId,
          amount: amountToPay,
          order: createdOrder,
          table_number: selectedTable?.table_number || null,
        });
        setCardResult(null);
        setSuccess(
          "Order created as unpaid. Complete the card simulation below.",
        );
        return;
      }

      if (paymentMethod === "UPI_TEST") {
        if (!createdOrderId) {
          throw new Error("Order ID was not returned by the server.");
        }

        setPendingUpiTestOrder({
          id: createdOrderId,
          amount: amountToPay,
          order: createdOrder,
          table_number: selectedTable?.table_number || null,
        });
        setUpiTestResult(null);
        setSuccess("Order created as unpaid. Choose a UPI test result below.");
        return;
      }

      setCompletedOrder({
        ...createdOrder,
        table_number: selectedTable?.table_number || null,
      });

      // Read the saved invoice without creating another order or payment.
      const orderId = createdOrder.id || createdOrder.order?.id;

      setInvoiceData(null);
      setInvoiceError("");

      if (orderId) {
        setInvoiceLoading(true);

        try {
          const invoiceResponse = await api.get(
            `/pos/orders/${orderId}/invoice`,
          );

          if (invoiceResponse.data?.success && invoiceResponse.data?.invoice) {
            setInvoiceData(invoiceResponse.data.invoice);
          } else {
            setInvoiceError("Unable to load invoice details.");
          }
        } catch (invoiceErr) {
          console.error("Invoice loading error:", invoiceErr);
          setInvoiceError(
            invoiceErr.response?.data?.message ||
              "Order was created, but invoice details could not be loaded.",
          );
        } finally {
          setInvoiceLoading(false);
        }
      } else {
        setInvoiceError(
          "Order was created, but its ID was not returned by the server.",
        );
      }

      setSuccess("Order created successfully.");
      setCart([]);
      setSelectedTableId("");
      loadTables(branchId);
      setDiscount("0");
      setPaymentAmount("");
      setCustomerName("");
      setCustomerPhone("");
      setDeliveryAddress("");
    } catch (err) {
      console.error("Create order error:", err);

      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to create the order. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const finishRazorpayOrder = async (pendingOrder, verificationData) => {
    setSuccess(verificationData?.message || "Razorpay payment verified successfully.");
    setInvoiceLoading(true);
    setInvoiceError("");
    setInvoiceData(null);

    try {
      const invoiceResponse = await api.get(
        `/pos/orders/${pendingOrder.id}/invoice`,
      );
      if (invoiceResponse.data?.success && invoiceResponse.data?.invoice) {
        setInvoiceData(invoiceResponse.data.invoice);
      } else {
        setInvoiceError("Payment was verified, but invoice details could not be loaded.");
      }
    } catch (invoiceErr) {
      console.error("Razorpay invoice loading error:", invoiceErr);
      setInvoiceError(
        invoiceErr.response?.data?.message ||
          "Payment was verified, but invoice details could not be loaded.",
      );
    } finally {
      setInvoiceLoading(false);
    }

    setCompletedOrder({
      ...pendingOrder.order,
      table_number: pendingOrder.table_number,
    });
    setPendingRazorpayOrder(null);
    setCart([]);
    setSelectedTableId("");
    setDiscount("0");
    setPaymentAmount("");
    setCustomerName("");
    setCustomerPhone("");
    setDeliveryAddress("");
    loadTables(branchId);
  };

  const handleRazorpayPayment = async (pendingOrder = pendingRazorpayOrder) => {
    if (!pendingOrder || razorpayProcessing) return;

    setRazorpayProcessing(true);
    setError("");
    setSuccess("");

    try {
      await loadRazorpayCheckout();

      let checkoutData = pendingOrder.checkoutData;

      // Create the gateway order once. Reuse it when the cashier retries
      // after closing Checkout or after a failed attempt.
      if (!checkoutData) {
        const isUpiPayment = pendingOrder.paymentMethod === "UPI";
        const orderResponse = await api.post(
          isUpiPayment
            ? "/pos/payments/razorpay/upi/order"
            : "/pos/payments/razorpay/order",
          {
            order_id: pendingOrder.id,
            amount: pendingOrder.amount,
          },
        );

        checkoutData = orderResponse.data;
        if (
          !checkoutData?.success ||
          !checkoutData?.razorpay_order_id ||
          !checkoutData?.key_id
        ) {
          throw new Error(
            checkoutData?.message || "Unable to start Razorpay Checkout.",
          );
        }

        const updatedPendingOrder = { ...pendingOrder, checkoutData };
        setPendingRazorpayOrder(updatedPendingOrder);
        pendingOrder = updatedPendingOrder;
      }

      const checkout = new window.Razorpay({
        key: checkoutData.key_id,
        amount: checkoutData.amount,
        currency: checkoutData.currency || "INR",
        name: checkoutData.restaurant_name || "Restaurant",
        description: `POS Order #${pendingOrder.id}`,
        order_id: checkoutData.razorpay_order_id,
        ...(pendingOrder.paymentMethod === "UPI"
          ? {
              method: {
                upi: true,
                card: false,
                netbanking: false,
                wallet: false,
              },
            }
          : {}),
        handler: async (paymentResponse) => {
          try {
            setRazorpayProcessing(true);
            const verifyResponse = await api.post(
              "/pos/payments/razorpay/verify",
              paymentResponse,
            );

            if (!verifyResponse.data?.success) {
              throw new Error(
                verifyResponse.data?.message || "Razorpay payment verification failed.",
              );
            }

            await finishRazorpayOrder(pendingOrder, verifyResponse.data);
          } catch (verifyError) {
            console.error("Razorpay verification error:", verifyError);
            setError(
              verifyError.response?.data?.message ||
                verifyError.message ||
                "Payment verification failed. Do not create another order; retry verification/support is required.",
            );
          } finally {
            setRazorpayProcessing(false);
          }
        },
        modal: {
          ondismiss: () => {
            setSuccess("Razorpay Checkout was closed. The order remains unpaid; you can retry payment.");
            setRazorpayProcessing(false);
          },
        },
        theme: { color: "#16834b" },
      });

      checkout.on("payment.failed", (event) => {
        setError(
          event?.error?.description ||
            "Razorpay payment failed. The order remains unpaid; you can retry.",
        );
        setRazorpayProcessing(false);
      });

      checkout.open();
    } catch (err) {
      console.error("Razorpay Checkout error:", err);
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to start Razorpay payment.",
      );
    } finally {
      setRazorpayProcessing(false);
    }
  };

  const handleSimulateCardPayment = async (outcome) => {
    if (!pendingCardOrder || cardProcessing) return;

    setCardProcessing(true);
    setError("");
    setSuccess("");
    setCardResult(null);

    try {
      const response = await api.post("/pos/payments/simulator/card", {
        order_id: pendingCardOrder.id,
        amount: pendingCardOrder.amount,
        outcome,
      });

      if (!response.data?.success) {
        throw new Error(response.data?.message || "Card simulation failed.");
      }

      setCardResult(response.data);

      if (outcome === "DECLINED") {
        setError(response.data.message || "The simulated card was declined.");
        return;
      }

      setSuccess(response.data.message || "Simulated card payment approved.");
      setInvoiceLoading(true);
      setInvoiceError("");
      setInvoiceData(null);

      try {
        const invoiceResponse = await api.get(
          `/pos/orders/${pendingCardOrder.id}/invoice`,
        );

        if (invoiceResponse.data?.success && invoiceResponse.data?.invoice) {
          setInvoiceData(invoiceResponse.data.invoice);
        } else {
          setInvoiceError(
            "Payment was recorded, but invoice details could not be loaded.",
          );
        }
      } catch (invoiceErr) {
        console.error("Invoice loading error:", invoiceErr);
        setInvoiceError(
          invoiceErr.response?.data?.message ||
            "Payment was recorded, but invoice details could not be loaded.",
        );
      } finally {
        setInvoiceLoading(false);
      }

      setCompletedOrder({
        ...pendingCardOrder.order,
        table_number: pendingCardOrder.table_number,
      });
      setPendingCardOrder(null);
      setCart([]);
      setSelectedTableId("");
      setDiscount("0");
      setPaymentAmount("");
      setCustomerName("");
      setCustomerPhone("");
      setDeliveryAddress("");
      loadTables(branchId);
    } catch (err) {
      console.error("Card simulation error:", err);
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to simulate card payment.",
      );
    } finally {
      setCardProcessing(false);
    }
  };

  const handleSimulateUpiPayment = async (outcome) => {
    if (!pendingUpiTestOrder || upiTestProcessing) return;

    setUpiTestProcessing(true);
    setError("");
    setSuccess("");
    setUpiTestResult(null);

    try {
      const response = await api.post("/pos/payments/simulator/upi", {
        order_id: pendingUpiTestOrder.id,
        amount: pendingUpiTestOrder.amount,
        outcome,
      });

      if (!response.data?.success) {
        throw new Error(response.data?.message || "UPI simulation failed.");
      }

      setUpiTestResult(response.data);

      if (outcome !== "SUCCESS") {
        setError(response.data.message || `Simulated UPI ${outcome.toLowerCase()}.`);
        return;
      }

      setSuccess(response.data.message || "UPI payment successful.");
      setInvoiceLoading(true);
      setInvoiceError("");
      setInvoiceData(null);

      try {
        const invoiceResponse = await api.get(
          `/pos/orders/${pendingUpiTestOrder.id}/invoice`,
        );
        if (invoiceResponse.data?.success && invoiceResponse.data?.invoice) {
          setInvoiceData(invoiceResponse.data.invoice);
        } else {
          setInvoiceError("Payment was recorded, but invoice details could not be loaded.");
        }
      } catch (invoiceErr) {
        console.error("UPI invoice loading error:", invoiceErr);
        setInvoiceError(
          invoiceErr.response?.data?.message ||
            "Payment was recorded, but invoice details could not be loaded.",
        );
      } finally {
        setInvoiceLoading(false);
      }

      setCompletedOrder({
        ...pendingUpiTestOrder.order,
        table_number: pendingUpiTestOrder.table_number,
      });
      setPendingUpiTestOrder(null);
      setCart([]);
      setSelectedTableId("");
      setDiscount("0");
      setPaymentAmount("");
      setCustomerName("");
      setCustomerPhone("");
      setDeliveryAddress("");
      loadTables(branchId);
    } catch (err) {
      console.error("UPI simulation error:", err);
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to simulate UPI payment.",
      );
    } finally {
      setUpiTestProcessing(false);
    }
  };

  const orderNumber =
    completedOrder?.order?.order_number ||
    completedOrder?.order_number ||
    "Order created";

  const printReceipt = () => {
    if (invoiceLoading) {
      alert("Please wait. Loading receipt details...");
      return;
    }

    if (!invoiceData) {
      alert(invoiceError || "Receipt details are unavailable.");
      return;
    }

    // Escape dynamic values before placing them into the standalone print document.
    const escapeHtml = (value) =>
      String(value ?? "").replace(/[&<>"']/g, (character) => {
        const entities = {
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        };
        return entities[character];
      });

    const invoice = invoiceData;
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const payments = Array.isArray(invoice.payments) ? invoice.payments : [];

    const itemRows = items
      .map(
        (item) => `
          <tr>
            <td>${escapeHtml(item.item_name)}</td>
            <td class="center">${escapeHtml(item.quantity)}</td>
            <td class="right">${formatCurrency(item.unit_price)}</td>
            <td class="right">${formatCurrency(item.line_total)}</td>
          </tr>
        `,
      )
      .join("");

    const paymentRows = payments
      .map(
        (payment) => `
          <div class="summary-row">
            <span>${escapeHtml(
              (payment.payment_method || "Payment").replaceAll("_", " "),
            )}</span>
            <strong>${formatCurrency(payment.amount)}</strong>
          </div>
        `,
      )
      .join("");

    const orderDate = formatSqlLocalDateTime(
      invoice.created_at_local ||
        invoice.placed_at_local ||
        invoice.created_at ||
        invoice.placed_at,
    );

    // Print inside a hidden iframe so no separate browser window is opened.
    const printFrame = document.createElement("iframe");

    printFrame.setAttribute("title", "POS receipt print frame");
    printFrame.setAttribute("aria-hidden", "true");

    Object.assign(printFrame.style, {
      position: "fixed",
      right: "0",
      bottom: "0",
      width: "1px",
      height: "1px",
      border: "0",
      opacity: "0",
      pointerEvents: "none",
    });

    const receiptHtml = `
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>POS Receipt - ${escapeHtml(
            invoice.display_number || orderNumber,
          )}</title>
          <style>
            @page {
              size: 80mm auto;
              margin: 0;
            }

            * {
              box-sizing: border-box;
            }

            html,
            body {
              width: 80mm;
              margin: 0;
              padding: 0;
              background: #fff;
              color: #000;
              font-family: Arial, Helvetica, sans-serif;
              font-size: 10px;
              line-height: 1.4;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }

            .receipt {
              width: 72mm;
              margin: 0 auto;
              padding: 4mm 0;
            }

            .header {
              margin-bottom: 9px;
              text-align: center;
              overflow-wrap: anywhere;
            }

            .header h2 {
              margin: 0 0 4px;
              font-size: 17px;
              font-weight: 700;
              text-transform: uppercase;
            }

            .header p {
              margin: 2px 0;
              font-size: 10px;
            }

            .divider {
              margin: 7px 0;
              border-top: 1px dashed #000;
            }

            .summary-row {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              gap: 6px;
              margin: 4px 0;
            }

            .summary-row span {
              flex: 1;
            }

            .summary-row strong {
              text-align: right;
              overflow-wrap: anywhere;
            }

            table {
              width: 100%;
              border-collapse: collapse;
              table-layout: fixed;
              font-size: 9px;
            }

            th {
              padding: 5px 1px;
              border-bottom: 1px dashed #000;
              text-align: left;
            }

            td {
              padding: 5px 1px;
              vertical-align: top;
              overflow-wrap: anywhere;
            }

            th:nth-child(1), td:nth-child(1) { width: 35%; }
            th:nth-child(2), td:nth-child(2) { width: 10%; }
            th:nth-child(3), td:nth-child(3) { width: 25%; }
            th:nth-child(4), td:nth-child(4) { width: 30%; }

            .center { text-align: center; }
            .right { text-align: right; }

            .grand-total {
              display: flex;
              justify-content: space-between;
              gap: 6px;
              margin: 9px 0;
              font-size: 13px;
              font-weight: 700;
            }

            .grand-total strong {
              text-align: right;
            }

            .payment-heading {
              margin-bottom: 5px;
              font-weight: 700;
            }

            .footer {
              margin-top: 13px;
              text-align: center;
            }

            .footer strong {
              font-size: 14px;
            }

            .footer p {
              margin: 3px 0;
            }

            @media screen {
              body {
                margin: 0 auto;
              }
            }
          </style>
        </head>
        <body>
          <main class="receipt">
            <header class="header">
              <h2>${escapeHtml(
                invoice.display_name || invoice.legal_name || "Restaurant",
              )}</h2>
              ${invoice.branch_name ? `<p>${escapeHtml(invoice.branch_name)}</p>` : ""}
              ${invoice.branch_phone ? `<p>Phone: ${escapeHtml(invoice.branch_phone)}</p>` : ""}
            </header>

            <div class="divider"></div>

            <div class="summary-row">
              <span>Order No:</span>
              <strong>${escapeHtml(invoice.display_number || orderNumber)}</strong>
            </div>
            <div class="summary-row">
              <span>Date:</span>
              <strong>${escapeHtml(orderDate)}</strong>
            </div>
            <div class="summary-row">
              <span>Order Type:</span>
              <strong>${escapeHtml(
                (invoice.order_type || orderType).replaceAll("_", " "),
              )}</strong>
            </div>
            ${
              invoice.table_number || completedOrder?.table_number
                ? `<div class="summary-row"><span>Table:</span><strong>${escapeHtml(
                    invoice.table_number || completedOrder.table_number,
                  )}</strong></div>`
                : ""
            }

            <div class="divider"></div>

            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th class="right">Price</th>
                  <th class="right">Total</th>
                </tr>
              </thead>
              <tbody>
                ${
                  itemRows ||
                  '<tr><td colspan="4">No items found</td></tr>'
                }
              </tbody>
            </table>

            <div class="divider"></div>

            <div class="summary-row">
              <span>Subtotal</span>
              <strong>${formatCurrency(invoice.subtotal)}</strong>
            </div>
            ${
              Number(invoice.discount_amount || 0) > 0
                ? `<div class="summary-row"><span>Discount</span><strong>-${formatCurrency(
                    invoice.discount_amount,
                  )}</strong></div>`
                : ""
            }
            <div class="summary-row">
              <span>GST</span>
              <strong>${formatCurrency(invoice.tax_amount)}</strong>
            </div>

            <div class="divider"></div>

            <div class="grand-total">
              <span>GRAND TOTAL</span>
              <strong>${formatCurrency(invoice.grand_total)}</strong>
            </div>

            <div class="divider"></div>

            <div class="payment-heading">PAYMENT</div>
            ${paymentRows}
            <div class="summary-row">
              <span>Amount Paid</span>
              <strong>${formatCurrency(invoice.amount_paid)}</strong>
            </div>
            ${
              Number(invoice.balance_due || 0) > 0
                ? `<div class="summary-row"><span>Balance Due</span><strong>${formatCurrency(
                    invoice.balance_due,
                  )}</strong></div>`
                : ""
            }

            <div class="divider"></div>

            <footer class="footer">
              <strong>Thank You!</strong>
              <p>Visit Again</p>
            </footer>
          </main>
        </body>
      </html>
    `;

    let hasStartedPrinting = false;
    let cleanupTimer;

    const removePrintFrame = () => {
      if (cleanupTimer) {
        window.clearTimeout(cleanupTimer);
      }

      if (printFrame.parentNode) {
        printFrame.parentNode.removeChild(printFrame);
      }
    };

    printFrame.onload = () => {
      if (hasStartedPrinting) return;

      const frameWindow = printFrame.contentWindow;
      if (!frameWindow) {
        removePrintFrame();
        alert("Unable to prepare the receipt for printing. Please try again.");
        return;
      }

      hasStartedPrinting = true;

      // Remove the iframe after the print dialog is closed (printed or cancelled).
      frameWindow.onafterprint = removePrintFrame;

      frameWindow.focus();

      // A short delay lets the browser finish applying the receipt styles.
      window.setTimeout(() => {
        try {
          frameWindow.print();
        } catch (printError) {
          console.error("POS receipt print error:", printError);
          removePrintFrame();
          alert("Unable to print the receipt. Please try again.");
        }
      }, 250);

      // Fallback cleanup for browsers that do not fire afterprint.
      cleanupTimer = window.setTimeout(removePrintFrame, 120000);
    };

    // Set srcdoc after registering onload so printing starts only after
    // the receipt document and its styles have loaded.
    printFrame.srcdoc = receiptHtml;
    document.body.appendChild(printFrame);
  };

  return (
    <div className="pos-page">
      <header className="pos-header">
        <div className="pos-header-title">
          <button
            type="button"
            className="pos-back-button"
            onClick={() => navigate("/dashboard")}
            aria-label="Back to dashboard"
            title="Back to dashboard"
          >
            <ArrowLeft size={18} />
            <span>Back</span>
          </button>

          <div className="pos-header-icon">
            <ShoppingCart size={23} />
          </div>

          <div>
            <h1>POS Billing</h1>
            <p>Create orders and collect payments</p>
          </div>
        </div>

        <div className="pos-header-actions">
          <div className="pos-branch-select">
            <label htmlFor="pos-branch">Branch</label>

            <span>
              {activeBranch?.branch_name || branch?.branch_name || "No active branch"}
            </span>
          </div>

          <button
            className="pos-refresh-button"
            onClick={() => loadMenu(branchId)}
            disabled={loading}
            title="Refresh menu"
          >
            <RefreshCw size={17} />
          </button>
        </div>
      </header>

      {error && (
        <div className="pos-alert pos-alert-error">
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss error">
            <X size={17} />
          </button>
        </div>
      )}

      {success && (
        <div className="pos-alert pos-alert-success">
          <CheckCircle2 size={18} />
          {success}
        </div>
      )}

      <div className="pos-layout">
        {/* Menu section */}
        <section className="pos-menu-section">
          <div className="pos-menu-heading">
            <div>
              <h2>Choose your items</h2>
              <p>{branch?.branch_name || "Selected branch"} menu</p>
            </div>

            <span className="pos-menu-count">{filteredItems.length} items</span>
          </div>

          <div className="pos-search">
            <Search size={19} />
            <input
              type="text"
              placeholder="Search dishes..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />

            {search && (
              <button onClick={() => setSearch("")} aria-label="Clear search">
                <X size={17} />
              </button>
            )}
          </div>

          <div className="pos-filter-row">
            <button
              className={foodFilter === "ALL" ? "active" : ""}
              onClick={() => setFoodFilter("ALL")}
            >
              All food
            </button>

            <button
              className={foodFilter === "VEG" ? "active" : ""}
              onClick={() => setFoodFilter("VEG")}
            >
              <span className="food-dot veg" />
              Veg
            </button>

            <button
              className={foodFilter === "NON_VEG" ? "active" : ""}
              onClick={() => setFoodFilter("NON_VEG")}
            >
              <span className="food-dot nonveg" />
              Non-veg
            </button>

            <button
              className={foodFilter === "EGG" ? "active" : ""}
              onClick={() => setFoodFilter("EGG")}
            >
              <span className="food-dot egg" />
              Egg
            </button>
          </div>

          <div className="pos-categories">
            <button
              className={activeCategory === "all" ? "active" : ""}
              onClick={() => setActiveCategory("all")}
            >
              All categories
            </button>

            {categories.map((category) => (
              <button
                key={category.id}
                className={
                  String(activeCategory) === String(category.id) ? "active" : ""
                }
                onClick={() => setActiveCategory(String(category.id))}
              >
                {category.category_name || category.name}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="pos-empty-state">
              <RefreshCw className="pos-loading-icon" size={30} />
              <h3>Loading menu...</h3>
              <p>Please wait while we fetch your menu items.</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="pos-empty-state">
              <Utensils size={34} />
              <h3>No menu items found</h3>
              <p>Try another search or category.</p>
            </div>
          ) : (
            <div className="pos-items-grid">
              {filteredItems.map((item) => {
                const inCart = cart.find(
                  (cartItem) => cartItem.menu_item_id === item.id,
                );

                return (
                  <article
                    className="pos-item-card"
                    key={item.id}
                    onClick={() => addToCart(item)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        addToCart(item);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`Add ${item.item_name} to cart`}
                  >
                    <div className="pos-item-top">
                      <span
                        className={`pos-food-indicator ${
                          item.food_type === "VEG"
                            ? "veg"
                            : item.food_type === "EGG"
                              ? "egg"
                              : "nonveg"
                        }`}
                      >
                        <span />
                      </span>

                      {inCart && (
                        <span className="pos-item-added">
                          {inCart.quantity} in cart
                        </span>
                      )}
                    </div>

                    <div className="pos-item-details">
                      <h3>{item.item_name}</h3>
                      <p>{item.description || "Freshly prepared"}</p>
                    </div>

                    <div className="pos-item-bottom">
                      <div>
                        <strong>{formatCurrency(item.price)}</strong>
                        <span>GST {Number(item.gst_rate || 0)}%</span>
                      </div>

                      <button
                        type="button"
                        className="pos-add-button"
                        onClick={(event) => {
                          event.stopPropagation();
                          addToCart(item);
                        }}
                        aria-label={`Add ${item.item_name}`}
                      >
                        <Plus size={19} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Cart section */}
        <aside className="pos-cart-section">
          <div className="pos-cart-heading">
            <div>
              <h2>
                <ShoppingCart size={20} />
                Current order
              </h2>
              <p>{itemCount} items in cart</p>
            </div>

            {cart.length > 0 && (
              <button
                className="pos-clear-button"
                onClick={clearCart}
                disabled={paymentPending}
              >
                Clear
              </button>
            )}
          </div>

          <div className="pos-order-type">
            {["DINE_IN", "TAKEAWAY", "DELIVERY"].map((type) => (
              <button
                key={type}
                className={orderType === type ? "active" : ""}
                onClick={() => changeOrderType(type)}
              >
                {type === "DINE_IN"
                  ? "Dine in"
                  : type === "TAKEAWAY"
                    ? "Takeaway"
                    : "Delivery"}
              </button>
            ))}
          </div>

          {orderType === "DINE_IN" && (
            <div className="pos-customer-fields pos-table-selector">
              <label htmlFor="pos-dining-table">Select dining table</label>

              {tablesLoading ? (
                <p>Loading available tables...</p>
              ) : availableTables.length > 0 ? (
                <select
                  id="pos-dining-table"
                  value={selectedTableId}
                  onChange={(event) => setSelectedTableId(event.target.value)}
                >
                  <option value="">Choose an available table</option>
                  {availableTables.map((table) => (
                    <option key={table.id} value={table.id}>
                      {table.table_number}
                      {table.section_name ? ` - ${table.section_name}` : ""}
                      {` (${table.capacity} seats)`}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="pos-table-empty">
                  No available tables in this branch. Add or free a table in
                  Table Management.
                </p>
              )}
            </div>
          )}

          <div className="pos-customer-fields">
            <input
              type="text"
              placeholder="Customer name (optional)"
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
            />

            <input
              type="tel"
              placeholder="Phone number (optional)"
              value={customerPhone}
              onChange={(event) => setCustomerPhone(event.target.value)}
            />

            {orderType === "DELIVERY" && (
              <textarea
                placeholder="Enter delivery address"
                value={deliveryAddress}
                onChange={(event) => setDeliveryAddress(event.target.value)}
                rows={2}
              />
            )}
          </div>

          <div className="pos-cart-items">
            {cart.length === 0 ? (
              <div className="pos-cart-empty">
                <div>
                  <ShoppingCart size={30} />
                </div>
                <h3>Your cart is empty</h3>
                <p>Select menu items to start a new order.</p>
              </div>
            ) : (
              cart.map((item) => (
                <div className="pos-cart-item" key={item.menu_item_id}>
                  <div className="pos-cart-item-info">
                    <strong>{item.item_name}</strong>
                    <span>{formatCurrency(item.price)} each</span>
                  </div>

                  <div className="pos-cart-item-actions">
                    <div className="pos-quantity-control">
                      <button
                        onClick={() => updateQuantity(item.menu_item_id, -1)}
                        aria-label="Decrease quantity"
                      >
                        <Minus size={13} />
                      </button>

                      <span>{item.quantity}</span>

                      <button
                        onClick={() => updateQuantity(item.menu_item_id, 1)}
                        aria-label="Increase quantity"
                      >
                        <Plus size={13} />
                      </button>
                    </div>

                    <strong>
                      {formatCurrency(item.price * item.quantity)}
                    </strong>

                    <button
                      className="pos-remove-item"
                      onClick={() => removeFromCart(item.menu_item_id)}
                      aria-label={`Remove ${item.item_name}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="pos-bill-summary">
            <div>
              <span>Subtotal</span>
              <strong>{formatCurrency(subtotal)}</strong>
            </div>

            <div className="pos-discount-row">
              <label htmlFor="pos-discount">Discount (₹)</label>
              <input
                id="pos-discount"
                type="number"
                min="0"
                max={subtotal}
                step="0.01"
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
                disabled={cart.length === 0}
              />
            </div>

            <div>
              <span>GST</span>
              <strong>{formatCurrency(taxAmount)}</strong>
            </div>

            <div className="pos-grand-total">
              <span>Grand total</span>
              <strong>{formatCurrency(grandTotal)}</strong>
            </div>
          </div>

          <div className="pos-payment-section">
            <h3>Payment method</h3>

            <div className="pos-payment-methods">
              <button
                className={paymentMethod === "CASH" ? "active" : ""}
                onClick={() => changePaymentMethod("CASH")}
                disabled={paymentPending}
              >
                <Banknote size={18} />
                Cash
              </button>

              <button
                className={paymentMethod === "UPI" ? "active" : ""}
                onClick={() => changePaymentMethod("UPI")}
                disabled={paymentPending}
              >
                <Smartphone size={18} />
                UPI
              </button>

              <button
                className={paymentMethod === "UPI_TEST" ? "active" : ""}
                onClick={() => changePaymentMethod("UPI_TEST")}
                disabled={paymentPending}
              >
                <Smartphone size={18} />
                UPI Test
              </button>

              <button
                className={paymentMethod === "CARD" ? "active" : ""}
                onClick={() => changePaymentMethod("CARD")}
                disabled={paymentPending}
              >
                <CreditCard size={18} />
                Card
              </button>

              <button
                className={paymentMethod === "RAZORPAY" ? "active" : ""}
                onClick={() => changePaymentMethod("RAZORPAY")}
                disabled={paymentPending}
              >
                <CreditCard size={18} />
                Online
              </button>
            </div>

            {paymentMethod === "UPI" && (
              <div className="pos-upi-panel">
                <div className="pos-upi-heading">
                  <Smartphone size={19} />
                  <div>
                    <strong>Razorpay UPI Payment</strong>
                    <span>UPI payment options will open through Razorpay Checkout.</span>
                  </div>
                </div>
                <p className="pos-payment-hint">
                  The order will remain unpaid until Razorpay confirms the payment.
                </p>
              </div>
            )}

            <label className="pos-payment-label" htmlFor="pos-payment">
              {paymentMethod === "UPI"
                ? "UPI amount to collect (₹)"
                : paymentMethod === "RAZORPAY"
                  ? "Online payment amount (₹)"
                  : "Amount received (₹)"}
            </label>

            <input
              id="pos-payment"
              className="pos-payment-input"
              type="number"
              min="0"
              max={grandTotal}
              step="0.01"
              placeholder={grandTotal.toFixed(2)}
              value={paymentAmount}
              onChange={(event) => setPaymentAmount(event.target.value)}
              disabled={paymentPending}
            />

            <p className="pos-payment-hint">
              {paymentMethod === "UPI"
                ? "Razorpay UPI Checkout will open after the unpaid order is created. Payment is confirmed by your backend."
                : paymentMethod === "UPI_TEST"
                  ? "Development-only UPI simulator. No real UPI app, QR scan, or money transfer is required."
                  : paymentMethod === "CARD"
                    ? "A development-only card simulation will appear after the order is created."
                    : paymentMethod === "RAZORPAY"
                      ? "Razorpay Checkout will open after the unpaid order is created. Payment is confirmed by your backend."
                      : "Amount to be collected from the customer."}
            </p>
          </div>

          {pendingRazorpayOrder && (
            <div className="pos-card-simulator">
              <div className="pos-card-simulator-heading">
                <CreditCard size={20} />
                <div>
                  <h3>
                    {pendingRazorpayOrder.paymentMethod === "UPI"
                      ? "Razorpay UPI Payment"
                      : "Razorpay Online Payment"}
                  </h3>
                  <p>Test Mode or live payment, based on your backend keys.</p>
                </div>
              </div>

              <div className="pos-card-simulator-summary">
                <span>Order #{pendingRazorpayOrder.id}</span>
                <strong>{formatCurrency(pendingRazorpayOrder.amount)}</strong>
              </div>

              <button
                type="button"
                className="pos-place-order"
                onClick={() => handleRazorpayPayment(pendingRazorpayOrder)}
                disabled={razorpayProcessing}
              >
                {razorpayProcessing
                  ? "Opening Razorpay..."
                  : pendingRazorpayOrder.paymentMethod === "UPI"
                    ? "Retry UPI Payment"
                    : "Retry Razorpay Payment"}
              </button>
              <p className="pos-payment-hint">
                This order remains unpaid until Razorpay payment verification succeeds.
              </p>
            </div>
          )}

          {pendingUpiTestOrder && (
            <div className="pos-card-simulator pos-upi-test-simulator">
              <div className="pos-card-simulator-heading">
                <Smartphone size={20} />
                <div>
                  <h3>Development UPI Simulator</h3>
                  <p>No real UPI app, QR scan, or money transfer required.</p>
                </div>
              </div>

              <div className="pos-card-simulator-summary">
                <span>Order #{pendingUpiTestOrder.id}</span>
                <strong>{formatCurrency(pendingUpiTestOrder.amount)}</strong>
              </div>

              <button
                type="button"
                className="pos-place-order"
                onClick={() => handleSimulateUpiPayment("SUCCESS")}
                disabled={upiTestProcessing}
              >
                {upiTestProcessing ? "Processing..." : "Simulate UPI Success"}
              </button>

              <button
                type="button"
                className="pos-card-decline-button"
                onClick={() => handleSimulateUpiPayment("FAILURE")}
                disabled={upiTestProcessing}
              >
                Simulate UPI Failure
              </button>

              <button
                type="button"
                className="pos-card-decline-button"
                onClick={() => handleSimulateUpiPayment("PENDING")}
                disabled={upiTestProcessing}
              >
                Simulate UPI Pending
              </button>

              {upiTestResult && (
                <p className="pos-card-simulator-result">
                  {upiTestResult.message}
                  <br />
                  Payment status: {upiTestResult.payment_status}
                  {upiTestResult.balance_due !== undefined && (
                    <>
                      <br />
                      Remaining balance: {formatCurrency(upiTestResult.balance_due)}
                    </>
                  )}
                </p>
              )}
            </div>
          )}

          {pendingCardOrder && (
            <div className="pos-card-simulator">
              <div className="pos-card-simulator-heading">
                <CreditCard size={20} />
                <div>
                  <h3>Development Card Simulator</h3>
                  <p>Test only — no real card or money is processed.</p>
                </div>
              </div>

              <div className="pos-card-simulator-summary">
                <span>Order #{pendingCardOrder.id}</span>
                <strong>{formatCurrency(pendingCardOrder.amount)}</strong>
              </div>

              <button
                type="button"
                className="pos-place-order"
                onClick={() => handleSimulateCardPayment("APPROVED")}
                disabled={cardProcessing}
              >
                {cardProcessing
                  ? "Processing..."
                  : "Simulate Successful Payment"}
              </button>

              <button
                type="button"
                className="pos-card-decline-button"
                onClick={() => handleSimulateCardPayment("DECLINED")}
                disabled={cardProcessing}
              >
                Simulate Declined Payment
              </button>

              {cardResult && (
                <p className="pos-card-simulator-result">
                  {cardResult.message}
                  {cardResult.balance_due !== undefined && (
                    <>
                      <br />
                      Remaining balance:{" "}
                      {formatCurrency(cardResult.balance_due)}
                    </>
                  )}
                </p>
              )}
            </div>
          )}

          <button
            className="pos-place-order"
            onClick={handleCreateOrder}
            disabled={
              submitting ||
              loading ||
              paymentPending ||
              cart.length === 0 ||
              (orderType === "DINE_IN" && (!selectedTableId || tablesLoading))
            }
          >
            {submitting ? (
              <>
                <RefreshCw size={18} className="pos-loading-icon" />
                Creating order...
              </>
            ) : (
              <>
                <Receipt size={19} />
                {paymentMethod === "UPI" || paymentMethod === "RAZORPAY"
                  ? paymentMethod === "UPI"
                    ? "Create order & pay with UPI"
                    : "Create order & pay online"
                  : paymentMethod === "UPI_TEST"
                    ? "Create order & test UPI"
                    : "Place order"} · {formatCurrency(grandTotal)}
              </>
            )}
          </button>
        </aside>
      </div>

      {/* Successful order modal */}
      {completedOrder && (
        <div className="pos-modal-backdrop">
          <div className="pos-success-modal">
            <button
              className="pos-modal-close"
              onClick={() => setCompletedOrder(null)}
              aria-label="Close"
            >
              <X size={20} />
            </button>

            <div className="pos-success-icon">
              <CheckCircle2 size={34} />
            </div>

            <h2>Order created!</h2>
            <p>Your order and recorded payment details have been saved.</p>

            {invoiceLoading && (
              <p className="pos-invoice-status">Loading invoice details...</p>
            )}

            {invoiceError && (
              <p className="pos-invoice-error">{invoiceError}</p>
            )}

            {invoiceData && (
              <p className="pos-invoice-status">
                Invoice details loaded successfully.
              </p>
            )}

            <div className="pos-receipt-preview">
              <span>Order number</span>
              <strong>{orderNumber}</strong>

              <span>Branch</span>
              <strong>{branch?.branch_name || "Selected branch"}</strong>

              <span>Order type</span>
              <strong>{orderType.replace("_", " ")}</strong>

              {completedOrder?.table_number && (
                <>
                  <span>Dining table</span>
                  <strong>{completedOrder.table_number}</strong>
                </>
              )}

              <span>Grand total</span>
              <strong>
                {formatCurrency(
                  invoiceData?.grand_total ??
                    completedOrder?.grand_total ??
                    grandTotal,
                )}
              </strong>
            </div>

            {/* 80mm POS Thermal Receipt */}
            <div className="pos-thermal-receipt">
              <div className="thermal-header">
                <h2>
                  {invoiceData?.display_name ||
                    invoiceData?.legal_name ||
                    "Restaurant"}
                </h2>

                {invoiceData?.branch_name && <p>{invoiceData.branch_name}</p>}

                {invoiceData?.branch_phone && (
                  <p>Phone: {invoiceData.branch_phone}</p>
                )}
              </div>

              <div className="thermal-line" />

              <div className="thermal-info">
                <div>
                  <span>Order No:</span>
                  <strong>{invoiceData?.display_number || orderNumber}</strong>
                </div>

                <div>
                  <span>Date:</span>
                  <strong>
                    {formatSqlLocalDateTime(
                      invoiceData?.created_at_local ||
                        invoiceData?.placed_at_local ||
                        invoiceData?.created_at ||
                        invoiceData?.placed_at,
                    )}
                  </strong>
                </div>

                <div>
                  <span>Order Type:</span>
                  <strong>
                    {(invoiceData?.order_type || orderType).replaceAll(
                      "_",
                      " ",
                    )}
                  </strong>
                </div>

                {(invoiceData?.table_number ||
                  completedOrder?.table_number) && (
                  <div>
                    <span>Table:</span>
                    <strong>
                      {invoiceData?.table_number ||
                        completedOrder?.table_number}
                    </strong>
                  </div>
                )}
              </div>

              <div className="thermal-line" />

              <table className="thermal-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Price</th>
                    <th>Total</th>
                  </tr>
                </thead>

                <tbody>
                  {(invoiceData?.items || []).map((item, index) => (
                    <tr key={item.id || index}>
                      <td>{item.item_name}</td>
                      <td>{item.quantity}</td>
                      <td>{formatCurrency(item.unit_price)}</td>
                      <td>{formatCurrency(item.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="thermal-line" />

              <div className="thermal-total-row">
                <span>Subtotal</span>
                <strong>{formatCurrency(invoiceData?.subtotal)}</strong>
              </div>

              {Number(invoiceData?.discount_amount || 0) > 0 && (
                <div className="thermal-total-row">
                  <span>Discount</span>
                  <strong>
                    -{formatCurrency(invoiceData.discount_amount)}
                  </strong>
                </div>
              )}

              <div className="thermal-total-row">
                <span>GST</span>
                <strong>{formatCurrency(invoiceData?.tax_amount)}</strong>
              </div>

              <div className="thermal-line" />

              <div className="thermal-grand-total">
                <span>GRAND TOTAL</span>
                <strong>{formatCurrency(invoiceData?.grand_total)}</strong>
              </div>

              <div className="thermal-line" />

              <div className="thermal-payment">
                <strong>PAYMENT</strong>

                {(invoiceData?.payments || []).map((payment, index) => (
                  <div className="thermal-total-row" key={payment.id || index}>
                    <span>
                      {(payment.payment_method || "Payment").replaceAll(
                        "_",
                        " ",
                      )}
                    </span>
                    <strong>{formatCurrency(payment.amount)}</strong>
                  </div>
                ))}

                <div className="thermal-total-row">
                  <span>Amount Paid</span>
                  <strong>{formatCurrency(invoiceData?.amount_paid)}</strong>
                </div>

                {Number(invoiceData?.balance_due || 0) > 0 && (
                  <div className="thermal-total-row">
                    <span>Balance Due</span>
                    <strong>{formatCurrency(invoiceData.balance_due)}</strong>
                  </div>
                )}
              </div>

              <div className="thermal-line" />

              <div className="thermal-footer">
                <strong>Thank You!</strong>
                <p>Visit Again</p>
              </div>
            </div>

            <div className="pos-modal-actions">
              <button
                className="pos-print-button"
                onClick={printReceipt}
                disabled={invoiceLoading || !invoiceData}
              >
                <Printer size={17} />
                {invoiceLoading ? "Loading..." : "Print Receipt"}
              </button>

              <button
                className="pos-done-button"
                onClick={() => setCompletedOrder(null)}
              >
                <ArrowLeft size={17} />
                Continue billing
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default POS;
