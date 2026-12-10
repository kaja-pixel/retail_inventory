import React, { useState, useEffect, useCallback } from 'react';
import { History, ArrowUpDown, ExternalLink, Search, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.js';
import { InventoryTransaction, PaginationMeta, TransactionType } from '../../types/index.js';
import { Pagination } from '../../components/Pagination.js';
import { Alert } from '../../components/Alert.js';

export const InventoryTransactions: React.FC = () => {
  const { isAdmin } = useAuth();
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    currentPage: 1,
    totalPages: 1,
    totalItems: 0,
    limit: 15,
  });

  const [search, setSearch] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [transactionType, setTransactionType] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('created_at');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const fetchTransactions = useCallback(
    async (page: number = 1) => {
      setIsLoading(true);
      setError('');
      try {
        const params: Record<string, any> = {
          page,
          limit: pagination.limit,
          sortBy,
          sortOrder,
        };
        if (appliedSearch.trim()) params.search = appliedSearch.trim();
        if (transactionType) params.transactionType = transactionType;
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;

        const res = await api.get('/inventory/transactions', { params });
        if (res.data?.success) {
          setTransactions(res.data.data.transactions);
          setPagination(res.data.data.pagination);
        }
      } catch (err) {
        setError(getApiErrorMessage(err));
      } finally {
        setIsLoading(false);
      }
    },
    [appliedSearch, transactionType, startDate, endDate, sortBy, sortOrder, pagination.limit]
  );

  useEffect(() => {
    fetchTransactions(1);
  }, [fetchTransactions]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(search);
  };

  const handleResetFilters = () => {
    setSearch('');
    setAppliedSearch('');
    setTransactionType('');
    setStartDate('');
    setEndDate('');
    setSortBy('created_at');
    setSortOrder('DESC');
  };

  const handleColumnSort = (field: string) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'ASC' ? 'DESC' : 'ASC'));
    } else {
      setSortBy(field);
      setSortOrder('DESC');
    }
  };

  const getBadgeStyle = (type: TransactionType) => {
    switch (type) {
      case 'RESTOCK':
      case 'RETURN':
        return 'bg-emerald-100 text-emerald-800';
      case 'DAMAGE':
      case 'LOSS':
      case 'SALE':
        return 'bg-rose-100 text-rose-800';
      default:
        return 'bg-purple-100 text-purple-800';
    }
  };

  const formatTypeLabel = (tx: InventoryTransaction) => {
    const category =
      tx.movement_category ||
      (['RESTOCK', 'RETURN'].includes(tx.transaction_type)
        ? 'IN'
        : ['SALE', 'DAMAGE', 'LOSS'].includes(tx.transaction_type)
        ? 'OUT'
        : tx.transaction_type === 'INITIAL'
        ? 'INITIAL'
        : 'ADJUSTMENT');

    if (category === tx.transaction_type) return category;
    return `${category} · ${tx.transaction_type}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Inventory Transaction History</h2>
          <p className="text-sm text-slate-500 mt-1">
            Audit ledger of every Stock IN, Stock OUT, and Stock Adjustment operation.
          </p>
        </div>

        {isAdmin && (
          <Link
            to="/inventory/operations"
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs transition-colors self-start sm:self-auto"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>New Stock Operation</span>
          </Link>
        )}
      </div>

      {/* Search, Filters & Sorting Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-col lg:flex-row gap-3">
          {/* Search Input */}
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              placeholder="Search by product name, SKU, reason, or performed by..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Filter by Movement / Transaction Type */}
          <div className="w-full lg:w-52">
            <select
              value={transactionType}
              onChange={(e) => setTransactionType(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">All Movement Types</option>
              <option value="IN">Stock IN (All)</option>
              <option value="OUT">Stock OUT (All)</option>
              <option value="ADJUSTMENT">Stock Adjustment</option>
              <option value="RESTOCK">IN · Restock</option>
              <option value="RETURN">IN · Customer Return</option>
              <option value="SALE">OUT · Sale</option>
              <option value="DAMAGE">OUT · Damaged Goods</option>
              <option value="LOSS">OUT · Loss / Shrinkage</option>
              <option value="INITIAL">Initial Setup</option>
            </select>
          </div>

          {/* Sort Dropdown */}
          <div className="w-full lg:w-52">
            <select
              value={`${sortBy}-${sortOrder}`}
              onChange={(e) => {
                const [sb, so] = e.target.value.split('-');
                setSortBy(sb);
                setSortOrder(so as 'ASC' | 'DESC');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            >
              <option value="created_at-DESC">Newest First</option>
              <option value="created_at-ASC">Oldest First</option>
              <option value="product_name-ASC">Product (A-Z)</option>
              <option value="product_name-DESC">Product (Z-A)</option>
              <option value="quantity_change-DESC">Qty Change (High-Low)</option>
              <option value="quantity_change-ASC">Qty Change (Low-High)</option>
              <option value="new_quantity-DESC">New Stock (High-Low)</option>
              <option value="new_quantity-ASC">New Stock (Low-High)</option>
            </select>
          </div>

          <button
            type="submit"
            className="px-4 py-2 bg-slate-900 text-white rounded-xl text-sm font-semibold hover:bg-slate-800 transition-colors shrink-0"
          >
            Search
          </button>
        </form>

        {/* Date Range & Reset Row */}
        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-medium">From:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-medium">To:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {(appliedSearch || transactionType || startDate || endDate || sortBy !== 'created_at' || sortOrder !== 'DESC') && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-slate-600 hover:text-indigo-600 font-medium ml-auto"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset filters</span>
            </button>
          )}
        </div>
      </div>

      {error && <Alert type="error" message={error} onClose={() => setError('')} />}

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('created_at')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Date & Time
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('product_name')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Product & SKU
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('transaction_type')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Transaction Type
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('previous_quantity')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Previous Stock
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('quantity_change')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Qty Changed
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('new_quantity')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    New Stock
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4">Reason</th>
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('user_name')}
                    className="inline-flex items-center gap-1 hover:text-slate-800"
                  >
                    Performed By
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <div className="inline-block w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mb-2" />
                    <p className="font-medium">Loading ledger records...</p>
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <History className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                    <p className="text-sm font-semibold text-slate-600">No stock movements found</p>
                    <p className="text-xs text-slate-400 mt-0.5">Try clearing search terms or filters</p>
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                      {new Date(tx.created_at).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4">
                      <Link
                        to={`/products/${tx.product_id}`}
                        className="font-semibold text-slate-900 hover:text-indigo-600 transition-colors inline-flex items-center gap-1"
                      >
                        {tx.product_name}
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </Link>
                      <span className="block text-[10px] font-mono text-slate-400">
                        {tx.product_sku}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`font-semibold px-2.5 py-0.5 rounded-full text-[11px] whitespace-nowrap ${getBadgeStyle(
                          tx.transaction_type
                        )}`}
                      >
                        {formatTypeLabel(tx)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-500">
                      {tx.previous_quantity}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold">
                      <span
                        className={
                          tx.quantity_change > 0 ? 'text-emerald-600' : 'text-rose-600'
                        }
                      >
                        {tx.quantity_change > 0
                          ? `+${tx.quantity_change}`
                          : tx.quantity_change}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900">
                      {tx.new_quantity}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 max-w-[240px]">
                      <p className="truncate font-medium">{tx.reason}</p>
                      {tx.notes && (
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {tx.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 font-medium whitespace-nowrap">
                      {tx.user_name || 'System / Batch'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-100 px-4">
          <Pagination
            meta={pagination}
            onPageChange={(p) => fetchTransactions(p)}
          />
        </div>
      </div>
    </div>
  );
};
