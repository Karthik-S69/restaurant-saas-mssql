import { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import "./FinanceDashboard.css";
import InvoiceTransactions from "./InvoiceTransactions";

const formatMoney = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

export default function FinanceDashboard() {
  const { user, memberships } = useAuth();

  const [selectedRestaurant, setSelectedRestaurant] = useState("");
  const [selectedBranch, setSelectedBranch] = useState("");
  const [branches, setBranches] = useState([]);
  const [overview, setOverview] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [showAccountForm, setShowAccountForm] = useState(false);
  const [showTransactionForm, setShowTransactionForm] = useState(false);
  const [showFundsForm, setShowFundsForm] = useState(false);
  const [showTransferForm, setShowTransferForm] = useState(false);

  const [transactionType, setTransactionType] = useState("income");

  const [accountForm, setAccountForm] = useState({
    accountName: "",
    accountKind: "BANK",
    bankName: "",
    accountHolderName: "",
    accountNumberLast4: "",
    ifscCode: "",
    openingBalance: "0",
    openingBalanceDate: new Date().toISOString().slice(0, 10),
  });

  const [transactionForm, setTransactionForm] = useState({
    bankAccountId: "",
    amount: "",
    description: "",
    entryDate: new Date().toISOString().slice(0, 10),
    expenseAccountCode: "6005",
  });

  const [fundForm, setFundForm] = useState({
    bankAccountId: "",
    sourceAccountCode: "3001",
    amount: "",
    description: "",
    entryDate: new Date().toISOString().slice(0, 10),
  });

  const [transferForm, setTransferForm] = useState({
    fromBankAccountId: "",
    toBankAccountId: "",
    amount: "",
    description: "",
    entryDate: new Date().toISOString().slice(0, 10),
  });

  // Only active owner/admin memberships are eligible.
  // Owner, Admin and Manager memberships can enter Finance.
  // Individual Finance permissions are verified by the backend.
  const financeMemberships = memberships.filter((membership) =>
    ["owner", "admin", "manager"].includes(
      String(membership.role || "").toLowerCase(),
    ),
  );

  useEffect(() => {
    if (!financeMemberships.length) return;

    const first = financeMemberships[0];

    setSelectedRestaurant(String(first.restaurant_id));
  }, [memberships]);

  useEffect(() => {
    if (!selectedRestaurant) return;

    loadBranches();
  }, [selectedRestaurant]);

  useEffect(() => {
    if (!selectedBranch || !selectedRestaurant) return;

    loadFinance();
  }, [selectedBranch, selectedRestaurant]);

  const getHeaders = () => ({
    "x-restaurant-id": selectedRestaurant,
  });

  const loadBranches = async () => {
    try {
      setLoading(true);
      setError("");

      // Use the branch information from the user's memberships.
      const branchIds = [
        ...new Set(
          financeMemberships
            .filter(
              (membership) =>
                String(membership.restaurant_id) === String(selectedRestaurant),
            )
            .map((membership) => membership.branch_id)
            .filter(Boolean),
        ),
      ];

      // If the owner membership has no branch, use the
      // existing branches API to retrieve restaurant branches.
      if (!branchIds.length) {
        const response = await api.get("/branches", {
          headers: getHeaders(),
        });

        const data = response.data.data || response.data.branches || [];

        setBranches(data);

        if (data.length) {
          setSelectedBranch(String(data[0].id));
        }

        return;
      }

      const response = await api.get("/branches", {
        headers: getHeaders(),
      });

      const data = response.data.data || response.data.branches || [];

      const filtered = data.filter((branch) =>
        branchIds.some((id) => String(id) === String(branch.id)),
      );
      setBranches(filtered);

      if (filtered.length) {
        setSelectedBranch(String(filtered[0].id));
      }
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.message || "Unable to load branches.");
    } finally {
      setLoading(false);
    }
  };

  const loadFinance = async () => {
    try {
      setLoading(true);
      setError("");

      const config = { headers: getHeaders() };

      // Load each section independently.
      const [overviewResult, accountsResult, transactionsResult] =
        await Promise.allSettled([
          api.get(`/finance/branches/${selectedBranch}/overview`, config),
          api.get(`/finance/branches/${selectedBranch}/bank-accounts`, config),
          api.get(`/finance/branches/${selectedBranch}/transactions`, config),
        ]);

      // Overview is required to display the main dashboard.
      if (overviewResult.status === "fulfilled") {
        setOverview(overviewResult.value.data.data);
      } else {
        console.error("Finance overview error:", overviewResult.reason);
        setError(
          overviewResult.reason?.response?.data?.message ||
            "Unable to load Finance overview.",
        );
        return;
      }

      // Accounts are optional if the user lacks View Accounts permission.
      if (accountsResult.status === "fulfilled") {
        setAccounts(accountsResult.value.data.data || []);
      } else {
        console.warn("Bank accounts unavailable:", accountsResult.reason);
        setAccounts([]);
      }

      // Transactions are optional if the user lacks View Transactions permission.
      if (transactionsResult.status === "fulfilled") {
        setTransactions(transactionsResult.value.data.data || []);
      } else {
        console.warn("Transactions unavailable:", transactionsResult.reason);
        setTransactions([]);
      }
    } catch (err) {
      console.error("Finance loading error:", err);
      setError(
        err.response?.data?.message || "Unable to load financial information.",
      );
    } finally {
      setLoading(false);
    }
  };

  const createAccount = async (event) => {
    event.preventDefault();

    try {
      setError("");
      setMessage("");

      await api.post(
        `/finance/branches/${selectedBranch}/bank-accounts`,
        {
          ...accountForm,
          openingBalance: Number(accountForm.openingBalance),
        },
        { headers: getHeaders() },
      );

      setMessage("Account created successfully.");

      setShowAccountForm(false);

      setAccountForm({
        accountName: "",
        accountKind: "BANK",
        bankName: "",
        accountHolderName: "",
        accountNumberLast4: "",
        ifscCode: "",
        openingBalance: "0",
        openingBalanceDate: new Date().toISOString().slice(0, 10),
      });

      await loadFinance();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to create account.");
    }
  };

  const createTransaction = async (event) => {
    event.preventDefault();

    try {
      setError("");
      setMessage("");

      const endpoint = transactionType === "income" ? "income" : "expenses";

      await api.post(
        `/finance/branches/${selectedBranch}/${endpoint}`,
        {
          ...transactionForm,
          amount: Number(transactionForm.amount),
          bankAccountId: Number(transactionForm.bankAccountId),
        },
        { headers: getHeaders() },
      );

      setMessage(
        transactionType === "income"
          ? "Income recorded successfully."
          : "Expense recorded successfully.",
      );

      setShowTransactionForm(false);

      setTransactionForm({
        bankAccountId: "",
        amount: "",
        description: "",
        entryDate: new Date().toISOString().slice(0, 10),
        expenseAccountCode: "6005",
      });

      await loadFinance();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save transaction.");
    }
  };

  const openFundsForm = (accountId) => {
    setFundForm({
      bankAccountId: String(accountId),
      sourceAccountCode: "3001",
      amount: "",
      description: "",
      entryDate: new Date().toISOString().slice(0, 10),
    });
    setShowFundsForm(true);
  };

  const addFunds = async (event) => {
    event.preventDefault();

    try {
      setError("");
      setMessage("");

      await api.post(
        `/finance/branches/${selectedBranch}/funds`,
        {
          ...fundForm,
          bankAccountId: Number(fundForm.bankAccountId),
          amount: Number(fundForm.amount),
        },
        { headers: getHeaders() },
      );

      setShowFundsForm(false);
      setMessage("Funds added successfully.");
      await loadFinance();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to add funds.");
    }
  };

  const transferFunds = async (event) => {
    event.preventDefault();

    try {
      setError("");
      setMessage("");

      await api.post(
        `/finance/branches/${selectedBranch}/transfers`,
        {
          ...transferForm,
          fromBankAccountId: Number(transferForm.fromBankAccountId),
          toBankAccountId: Number(transferForm.toBankAccountId),
          amount: Number(transferForm.amount),
        },
        { headers: getHeaders() },
      );

      setShowTransferForm(false);
      setMessage("Account transfer completed successfully.");
      setTransferForm({
        fromBankAccountId: "",
        toBankAccountId: "",
        amount: "",
        description: "",
        entryDate: new Date().toISOString().slice(0, 10),
      });
      await loadFinance();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to transfer funds.");
    }
  };

  if (!financeMemberships.length) {
    return (
      <div className="finance-page">
        <div className="finance-error">
          You do not have permission to access Finance.
        </div>
      </div>
    );
  }

  return (
    <div className="finance-page">
      <div className="finance-header">
        <div>
          <span className="finance-eyebrow">RESTAURANT MANAGEMENT</span>

          <h1>Finance & Accounts</h1>

          <p>Monitor branch balances, income, expenses and transactions.</p>
        </div>

        <button
          className="finance-primary-button"
          onClick={() => setShowAccountForm(true)}
        >
          + Add Account
        </button>
      </div>

      <div className="finance-filters">
        <div>
          <label>Restaurant</label>

          <select
            value={selectedRestaurant}
            onChange={(e) => {
              setSelectedRestaurant(e.target.value);
              setSelectedBranch("");
              setOverview(null);
            }}
          >
            {financeMemberships.map((membership) => (
              <option
                key={membership.membership_id}
                value={membership.restaurant_id}
              >
                {membership.restaurant_name ||
                  `Restaurant ${membership.restaurant_id}`}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label>Branch</label>

          <select
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
          >
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.branch_name}
              </option>
            ))}
          </select>
        </div>

        <button
          className="finance-secondary-button"
          onClick={loadFinance}
          disabled={!selectedBranch || loading}
        >
          Refresh
        </button>
      </div>

      {error && <div className="finance-error">{error}</div>}
      {message && <div className="finance-success">{message}</div>}

      {loading && (
        <div className="finance-loading">Loading financial information...</div>
      )}

      {!loading && overview && (
        <>
          <div className="finance-summary-grid">
            <div className="finance-card balance-card">
              <span>Total Bank & Cash Balance</span>
              <h2>{formatMoney(overview.totalBalance)}</h2>
              <small>Selected branch</small>
            </div>

            <div className="finance-card">
              <span>Total Recorded Income</span>
              <h2>{formatMoney(overview.totalIncome)}</h2>
              <small>Posted income entries</small>
            </div>

            <div className="finance-card">
              <span>Total Recorded Expenses</span>
              <h2>{formatMoney(overview.totalExpenses)}</h2>
              <small>Posted expense entries</small>
            </div>

            <div className="finance-card">
              <span>Recorded Net Result</span>
              <h2
                className={
                  Number(overview.netProfit) >= 0
                    ? "positive-amount"
                    : "negative-amount"
                }
              >
                {formatMoney(overview.netProfit)}
              </h2>
              <small>Income minus recorded expenses</small>
            </div>
          </div>

          <div className="finance-section">
            <div className="finance-section-header">
              <div>
                <h2>Bank & Cash Accounts</h2>
                <p>Accounts maintained by this branch</p>
              </div>

              <button
                className="finance-secondary-button"
                onClick={() => setShowAccountForm(true)}
              >
                Add Account
              </button>

              <button
                type="button"
                className="finance-secondary-button"
                onClick={() => setShowTransferForm(true)}
                disabled={
                  accounts.filter((account) => account.is_active).length < 2
                }
              >
                Transfer Money
              </button>
            </div>

            <div className="finance-account-grid">
              {accounts.length ? (
                accounts.map((account) => {
                  const accountOverview = overview.bankAccounts?.find(
                    (item) => String(item.id) === String(account.id),
                  );

                  const currentBalance = Number(
                    accountOverview?.current_balance ??
                      accountOverview?.ledger_movement ??
                      account.opening_balance ??
                      0,
                  );

                  return (
                    <div className="finance-account-card" key={account.id}>
                      <div className="finance-account-info">
                        <div className="finance-account-icon">
                          {account.account_kind === "CASH" ? "₹" : "▣"}
                        </div>

                        <div className="finance-account-details">
                          <h3>{account.account_name}</h3>
                          <p>{account.bank_name || account.account_kind}</p>
                          <strong>{formatMoney(currentBalance)}</strong>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="finance-add-money-button"
                        onClick={() => openFundsForm(account.id)}
                      >
                        <span aria-hidden="true">+</span>
                        Add Money
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="finance-empty">
                  No bank or cash accounts added yet.
                </div>
              )}
            </div>
          </div>

          <div className="finance-section">
            <div className="finance-section-header">
              <div>
                <h2>Recent Transactions</h2>
                <p>Latest financial journal entries</p>
              </div>

              <button
                className="finance-primary-button"
                onClick={() => setShowTransactionForm(true)}
              >
                + Add Transaction
              </button>
            </div>

            <div className="finance-table-wrapper">
              <table className="finance-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Description</th>
                    <th>Accounts</th>
                    <th>Debit</th>
                    <th>Credit</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {transactions.map((transaction) => (
                    <tr key={transaction.id}>
                      <td>{String(transaction.entry_date).slice(0, 10)}</td>
                      <td>{transaction.entry_number}</td>
                      <td>{transaction.description}</td>
                      <td>{transaction.accounts || "-"}</td>
                      <td>{formatMoney(transaction.total_debit)}</td>
                      <td>{formatMoney(transaction.total_credit)}</td>
                      <td>
                        <span className="finance-status">
                          {transaction.status}
                        </span>
                      </td>
                    </tr>
                  ))}

                  {!transactions.length && (
                    <tr>
                      <td colSpan="7" className="finance-empty">
                        No transactions recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <InvoiceTransactions
            branchId={selectedBranch}
            restaurantId={selectedRestaurant}
          />
        </>
      )}

      {showAccountForm && (
        <div className="finance-modal-backdrop">
          <form className="finance-modal" onSubmit={createAccount}>
            <div className="finance-modal-header">
              <h2>Add Bank / Cash Account</h2>

              <button type="button" onClick={() => setShowAccountForm(false)}>
                ×
              </button>
            </div>

            <label>Account Name *</label>
            <input
              required
              value={accountForm.accountName}
              onChange={(e) =>
                setAccountForm({
                  ...accountForm,
                  accountName: e.target.value,
                })
              }
              placeholder="Example: HDFC Main Account"
            />

            <label>Account Type *</label>
            <select
              value={accountForm.accountKind}
              onChange={(e) =>
                setAccountForm({
                  ...accountForm,
                  accountKind: e.target.value,
                })
              }
            >
              <option value="BANK">Bank</option>
              <option value="CASH">Cash</option>
              <option value="UPI_CLEARING">UPI Clearing</option>
            </select>

            {accountForm.accountKind === "BANK" && (
              <>
                <label>Bank Name</label>
                <input
                  value={accountForm.bankName}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      bankName: e.target.value,
                    })
                  }
                />

                <label>Account Holder</label>
                <input
                  value={accountForm.accountHolderName}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      accountHolderName: e.target.value,
                    })
                  }
                />

                <label>Last 4 Digits</label>
                <input
                  maxLength="4"
                  value={accountForm.accountNumberLast4}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      accountNumberLast4: e.target.value.replace(/\D/g, ""),
                    })
                  }
                />

                <label>IFSC Code</label>
                <input
                  value={accountForm.ifscCode}
                  onChange={(e) =>
                    setAccountForm({
                      ...accountForm,
                      ifscCode: e.target.value.toUpperCase(),
                    })
                  }
                />
              </>
            )}

            <label>Opening Balance *</label>
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={accountForm.openingBalance}
              onChange={(e) =>
                setAccountForm({
                  ...accountForm,
                  openingBalance: e.target.value,
                })
              }
            />

            <label>Opening Balance Date *</label>
            <input
              required
              type="date"
              value={accountForm.openingBalanceDate}
              onChange={(e) =>
                setAccountForm({
                  ...accountForm,
                  openingBalanceDate: e.target.value,
                })
              }
            />

            <div className="finance-modal-actions">
              <button
                type="button"
                className="finance-secondary-button"
                onClick={() => setShowAccountForm(false)}
              >
                Cancel
              </button>

              <button type="submit" className="finance-primary-button">
                Save Account
              </button>
            </div>
          </form>
        </div>
      )}

      {showTransactionForm && (
        <div className="finance-modal-backdrop">
          <form className="finance-modal" onSubmit={createTransaction}>
            <div className="finance-modal-header">
              <h2>Add Transaction</h2>

              <button
                type="button"
                onClick={() => setShowTransactionForm(false)}
              >
                ×
              </button>
            </div>

            <label>Transaction Type</label>
            <select
              value={transactionType}
              onChange={(e) => setTransactionType(e.target.value)}
            >
              <option value="income">Income</option>
              <option value="expense">Expense</option>
            </select>

            <label>Bank / Cash Account *</label>
            <select
              required
              value={transactionForm.bankAccountId}
              onChange={(e) =>
                setTransactionForm({
                  ...transactionForm,
                  bankAccountId: e.target.value,
                })
              }
            >
              <option value="">Select Account</option>

              {accounts
                .filter((account) => account.is_active)
                .map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.account_name}
                  </option>
                ))}
            </select>

            {transactionType === "expense" && (
              <>
                <label>Expense Category</label>
                <select
                  value={transactionForm.expenseAccountCode}
                  onChange={(e) =>
                    setTransactionForm({
                      ...transactionForm,
                      expenseAccountCode: e.target.value,
                    })
                  }
                >
                  <option value="6005">Other Expenses</option>
                  <option value="6002">Rent</option>
                  <option value="6003">Electricity</option>
                  <option value="6004">Maintenance</option>
                  <option value="6001">Salary</option>
                </select>
              </>
            )}

            <label>Amount *</label>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={transactionForm.amount}
              onChange={(e) =>
                setTransactionForm({
                  ...transactionForm,
                  amount: e.target.value,
                })
              }
            />

            <label>Description *</label>
            <input
              required
              value={transactionForm.description}
              onChange={(e) =>
                setTransactionForm({
                  ...transactionForm,
                  description: e.target.value,
                })
              }
              placeholder="Enter transaction details"
            />

            <label>Date *</label>
            <input
              required
              type="date"
              value={transactionForm.entryDate}
              onChange={(e) =>
                setTransactionForm({
                  ...transactionForm,
                  entryDate: e.target.value,
                })
              }
            />

            <div className="finance-modal-actions">
              <button
                type="button"
                className="finance-secondary-button"
                onClick={() => setShowTransactionForm(false)}
              >
                Cancel
              </button>

              <button type="submit" className="finance-primary-button">
                Save Transaction
              </button>
            </div>
          </form>
        </div>
      )}

      {showFundsForm && (
        <div className="finance-modal-backdrop">
          <form className="finance-modal" onSubmit={addFunds}>
            <div className="finance-modal-header">
              <h2>Add Money to Account</h2>
              <button type="button" onClick={() => setShowFundsForm(false)}>
                ×
              </button>
            </div>

            <label>Funding Source *</label>
            <select
              required
              value={fundForm.sourceAccountCode}
              onChange={(e) =>
                setFundForm({
                  ...fundForm,
                  sourceAccountCode: e.target.value,
                })
              }
            >
              <option value="3001">Owner / Personal Funds</option>
              <option value="4002">Other Income</option>
            </select>

            <label>Amount *</label>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={fundForm.amount}
              onChange={(e) =>
                setFundForm({ ...fundForm, amount: e.target.value })
              }
            />

            <label>Description *</label>
            <input
              required
              value={fundForm.description}
              onChange={(e) =>
                setFundForm({ ...fundForm, description: e.target.value })
              }
              placeholder="Enter funding details"
            />

            <label>Date *</label>
            <input
              required
              type="date"
              value={fundForm.entryDate}
              onChange={(e) =>
                setFundForm({ ...fundForm, entryDate: e.target.value })
              }
            />

            <div className="finance-modal-actions">
              <button
                type="button"
                className="finance-secondary-button"
                onClick={() => setShowFundsForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="finance-primary-button">
                Add Money
              </button>
            </div>
          </form>
        </div>
      )}

      {showTransferForm && (
        <div className="finance-modal-backdrop">
          <form className="finance-modal" onSubmit={transferFunds}>
            <div className="finance-modal-header">
              <h2>Transfer Between Accounts</h2>
              <button type="button" onClick={() => setShowTransferForm(false)}>
                ×
              </button>
            </div>

            <label>From Account *</label>
            <select
              required
              value={transferForm.fromBankAccountId}
              onChange={(e) =>
                setTransferForm({
                  ...transferForm,
                  fromBankAccountId: e.target.value,
                })
              }
            >
              <option value="">Select Source Account</option>
              {accounts
                .filter((account) => account.is_active)
                .map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.account_name}
                  </option>
                ))}
            </select>

            <label>To Account *</label>
            <select
              required
              value={transferForm.toBankAccountId}
              onChange={(e) =>
                setTransferForm({
                  ...transferForm,
                  toBankAccountId: e.target.value,
                })
              }
            >
              <option value="">Select Destination Account</option>
              {accounts
                .filter(
                  (account) =>
                    account.is_active &&
                    String(account.id) !==
                      String(transferForm.fromBankAccountId),
                )
                .map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.account_name}
                  </option>
                ))}
            </select>

            <label>Amount *</label>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={transferForm.amount}
              onChange={(e) =>
                setTransferForm({ ...transferForm, amount: e.target.value })
              }
            />

            <label>Description</label>
            <input
              value={transferForm.description}
              onChange={(e) =>
                setTransferForm({
                  ...transferForm,
                  description: e.target.value,
                })
              }
              placeholder="Transfer details"
            />

            <label>Date *</label>
            <input
              required
              type="date"
              value={transferForm.entryDate}
              onChange={(e) =>
                setTransferForm({ ...transferForm, entryDate: e.target.value })
              }
            />

            <div className="finance-modal-actions">
              <button
                type="button"
                className="finance-secondary-button"
                onClick={() => setShowTransferForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="finance-primary-button">
                Transfer Money
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
