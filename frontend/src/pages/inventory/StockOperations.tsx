import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  SlidersHorizontal,
  ArrowRight,
  CheckCircle2,
  Package,
  History,
  RefreshCw,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../../services/api.js';
import { Product, InventoryTransaction } from '../../types/index.js';
import { Alert } from '../../components/Alert.js';
import { Modal } from '../../components/Modal.js';

type OperationTab = 'IN' | 'OUT' | 'ADJUSTMENT';

export const StockOperations: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab')?.toUpperCase() as OperationTab) || 'IN';

  const [activeTab, setActiveTab] = useState<OperationTab>(
    ['IN', 'OUT', 'ADJUSTMENT'].includes(initialTab) ? initialTab : 'IN'
  );
  const [products, setProducts] = useState<Product[]>([]);
  const [recentTransactions, setRecentTransactions] = useState<InventoryTransaction[]>([]);
  const [isLoadingProducts, setIsLoadingProducts] = useState<boolean>(true);

  const [selectedProductId, setSelectedProductId] = useState<string>(searchParams.get('productId') || '');
  const selectedProductIdRef = useRef<string>(selectedProductId);
  selectedProductIdRef.current = selectedProductId;

  const [inType, setInType] = useState<'RESTOCK' | 'RETURN'>('RESTOCK');
  const [outType, setOutType] = useState<'SALE' | 'DAMAGE' | 'LOSS'>('SALE');
  const [quantity, setQuantity] = useState<string>('1');
  const [actualQuantity, setActualQuantity] = useState<string>('0');
  const [reason, setReason] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [error, setError] = useState<string>('');
  const [success, setSuccess] = useState<string>('');
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setIsLoadingProducts(true);
    try {
      const [prodRes, txRes] = await Promise.all([
        api.get('/products', { params: { page: 1, limit: 100, sortBy: 'name', sortOrder: 'ASC' } }),
        api.get('/inventory/transactions', { params: { page: 1, limit: 8 } }),
      ]);
      if (prodRes.data?.success) {
        const list: Product[] = prodRes.data.data.products || [];
        setProducts(list);
        const currentSelected = selectedProductIdRef.current;
        if (!currentSelected && list.length > 0) {
          setSelectedProductId(list[0].id);
          setActualQuantity(String(list[0].stock_quantity));
        } else if (currentSelected) {
          const current = list.find((p) => p.id === currentSelected);
          if (current) setActualQuantity(String(current.stock_quantity));
        }
      }
      if (txRes.data?.success) {
        setRecentTransactions(txRes.data.data.transactions || []);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setIsLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedProduct = products.find((p) => p.id === selectedProductId) || null;
  const currentStock = selectedProduct ? Number(selectedProduct.stock_quantity) : 0;

  const handleProductChange = (productId: string) => {
    setSelectedProductId(productId);
    const prod = products.find((p) => p.id === productId);
    if (prod) {
      setActualQuantity(String(prod.stock_quantity));
    }
    setError('');
    setSuccess('');
  };

  const qtyNum = parseInt(quantity, 10);
  const actualNum = parseInt(actualQuantity, 10);

  let effectiveChange = 0;
  let projectedStock = currentStock;

  if (activeTab === 'IN') {
    effectiveChange = Number.isNaN(qtyNum) ? 0 : Math.abs(qtyNum);
    projectedStock = currentStock + effectiveChange;
  } else if (activeTab === 'OUT') {
    effectiveChange = Number.isNaN(qtyNum) ? 0 : -Math.abs(qtyNum);
    projectedStock = currentStock + effectiveChange;
  } else {
    projectedStock = Number.isNaN(actualNum) ? currentStock : actualNum;
    effectiveChange = projectedStock - currentStock;
  }

  const handleValidateAndConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!selectedProduct) {
      setError('Please select a product.');
      return;
    }

    if (activeTab === 'IN' || activeTab === 'OUT') {
      if (quantity.trim() === '' || Number.isNaN(qtyNum) || qtyNum <= 0 || !Number.isInteger(Number(quantity))) {
        setError('Quantity must be a positive whole number greater than 0.');
        return;
      }
      if (activeTab === 'OUT' && qtyNum > currentStock) {
        setError(`Insufficient stock: cannot deduct ${qtyNum} units when only ${currentStock} units are available.`);
        return;
      }
    } else {
      if (actualQuantity.trim() === '' || Number.isNaN(actualNum) || actualNum < 0 || !Number.isInteger(Number(actualQuantity))) {
        setError('Actual physical stock count must be 0 or a positive whole number.');
        return;
      }
      if (effectiveChange === 0) {
        setError(`Actual physical stock (${actualNum}) already equals current system stock (${currentStock}).`);
        return;
      }
    }

    if (reason.trim().length < 2) {
      setError('Please enter a clear reason (at least 2 characters).');
      return;
    }

    setIsConfirmModalOpen(true);
  };

  const handleExecuteOperation = async () => {
    if (!selectedProduct) return;
    setIsSubmitting(true);
    setError('');

    try {
      let res;
      if (activeTab === 'IN') {
        res = await api.post('/inventory/stock-in', {
          productId: selectedProduct.id,
          quantity: qtyNum,
          transactionType: inType,
          reason: reason.trim(),
          notes: notes.trim() || undefined,
        });
      } else if (activeTab === 'OUT') {
        res = await api.post('/inventory/stock-out', {
          productId: selectedProduct.id,
          quantity: qtyNum,
          transactionType: outType,
          reason: reason.trim(),
          notes: notes.trim() || undefined,
        });
      } else {
        res = await api.post('/inventory/stock-adjustment', {
          productId: selectedProduct.id,
          actualQuantity: actualNum,
          reason: reason.trim(),
          notes: notes.trim() || undefined,
        });
      }

      const updatedStock = res.data?.data?.updatedStock ?? projectedStock;
      setSuccess(
        `Stock ${activeTab} recorded for "${selectedProduct.name}" (${selectedProduct.sku}). Stock updated from ${currentStock} to ${updatedStock} units.`
      );
      setIsConfirmModalOpen(false);
      setQuantity('1');
      setReason('');
      setNotes('');
      await loadData();
      setActualQuantity(String(updatedStock));
    } catch (err) {
      setError(getApiErrorMessage(err));
      setIsConfirmModalOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Inventory Stock Operations</h2>
          <p className="text-sm text-slate-500 mt-1">
            Execute atomic Stock IN receipts, Stock OUT dispatches, and physical Stock Adjustments.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            className="p-2 border border-slate-200 bg-white hover:bg-slate-50 rounded-xl text-slate-600 transition-colors shadow-xs"
            title="Refresh inventory"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <Link
            to="/inventory/transactions"
            className="inline-flex items-center gap-2 px-4 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-sm font-semibold shadow-xs transition-colors"
          >
            <History className="w-4 h-4 text-indigo-600" />
            <span>Transaction History</span>
          </Link>
        </div>
      </div>

      {error && <Alert type="error" message={error} onClose={() => setError('')} />}
      {success && <Alert type="success" message={success} onClose={() => setSuccess('')} />}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Operation Form */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          {/* Operation Selector Tabs */}
          <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => {
                setActiveTab('IN');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'IN'
                  ? 'border-emerald-600 text-emerald-700 bg-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ArrowDownCircle className="w-4 h-4" />
              <span>Stock IN</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('OUT');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'OUT'
                  ? 'border-rose-600 text-rose-700 bg-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ArrowUpCircle className="w-4 h-4" />
              <span>Stock OUT</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('ADJUSTMENT');
                setError('');
                if (selectedProduct) setActualQuantity(String(selectedProduct.stock_quantity));
              }}
              className={`flex items-center justify-center gap-2 py-3.5 px-4 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'ADJUSTMENT'
                  ? 'border-indigo-600 text-indigo-700 bg-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Stock Adjustment</span>
            </button>
          </div>

          <form onSubmit={handleValidateAndConfirm} className="p-6 space-y-5">
            {/* Operation Summary Description */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              {activeTab === 'IN' && (
                <span>
                  <strong className="text-emerald-700">Stock IN:</strong> Add received supplier shipments or customer returns to existing inventory.
                </span>
              )}
              {activeTab === 'OUT' && (
                <span>
                  <strong className="text-rose-700">Stock OUT:</strong> Deduct sold, issued, damaged, or lost units. Prevents negative inventory automatically.
                </span>
              )}
              {activeTab === 'ADJUSTMENT' && (
                <span>
                  <strong className="text-indigo-700">Stock Adjustment:</strong> Reconcile system stock to match the actual counted physical stock.
                </span>
              )}
            </div>

            {/* Product Select */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Select Product <span className="text-rose-500">*</span>
              </label>
              {isLoadingProducts ? (
                <div className="text-xs text-slate-400 py-2">Loading products...</div>
              ) : (
                <select
                  value={selectedProductId}
                  onChange={(e) => handleProductChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  required
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku}) — Current: {p.stock_quantity} units
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Selected Product Snapshot */}
            {selectedProduct && (
              <div className="grid grid-cols-3 gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                <div>
                  <span className="text-slate-400 block">SKU</span>
                  <span className="font-mono font-semibold text-slate-800">{selectedProduct.sku}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Current Stock</span>
                  <span className="font-bold text-slate-900">{currentStock} units</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Low-Stock Threshold</span>
                  <span className="font-semibold text-slate-700">{selectedProduct.low_stock_threshold} units</span>
                </div>
              </div>
            )}

            {/* Tab-specific inputs */}
            {activeTab === 'IN' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Receipt Type
                  </label>
                  <select
                    value={inType}
                    onChange={(e) => setInType(e.target.value as 'RESTOCK' | 'RETURN')}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="RESTOCK">Supplier Restock (RESTOCK)</option>
                    <option value="RETURN">Customer Return (RETURN)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Quantity to Add <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>
              </div>
            )}

            {activeTab === 'OUT' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Issue / Removal Type
                  </label>
                  <select
                    value={outType}
                    onChange={(e) => setOutType(e.target.value as 'SALE' | 'DAMAGE' | 'LOSS')}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="SALE">Sales / Order Dispatch (SALE)</option>
                    <option value="DAMAGE">Damaged Inventory (DAMAGE)</option>
                    <option value="LOSS">Loss / Shrinkage (LOSS)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Quantity to Deduct <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={currentStock > 0 ? currentStock : undefined}
                    step="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>
              </div>
            )}

            {activeTab === 'ADJUSTMENT' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Actual Physical Stock Count <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={actualQuantity}
                  onChange={(e) => setActualQuantity(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  required
                />
                <p className="text-xs text-slate-500 mt-1">
                  System will automatically calculate the variance ({effectiveChange >= 0 ? `+${effectiveChange}` : effectiveChange} units) against current stock ({currentStock}).
                </p>
              </div>
            )}

            {/* Live Stock Projection */}
            <div className="p-3.5 bg-indigo-50/70 rounded-xl border border-indigo-100 flex items-center justify-between text-xs">
              <span className="font-semibold text-indigo-900">Projected Stock After Operation:</span>
              <div className="flex items-center gap-2 font-bold text-indigo-950">
                <span>{currentStock}</span>
                <ArrowRight className="w-4 h-4 text-indigo-500" />
                <span className={projectedStock < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                  {projectedStock} units
                </span>
                <span className="font-mono text-slate-500">
                  ({effectiveChange >= 0 ? `+${effectiveChange}` : effectiveChange})
                </span>
              </div>
            </div>

            {/* Reason */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Reason <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder={
                  activeTab === 'IN'
                    ? 'e.g. Received supplier invoice #INV-902'
                    : activeTab === 'OUT'
                    ? 'e.g. Retail customer dispatch #ORD-441'
                    : 'e.g. Weekly warehouse physical count audit'
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Notes (Optional)
              </label>
              <textarea
                rows={2}
                placeholder="Reference number, batch details, or supervisor remarks..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500 resize-none"
              />
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isLoadingProducts || !selectedProduct || projectedStock < 0}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {activeTab === 'IN'
                  ? 'Review Stock IN'
                  : activeTab === 'OUT'
                  ? 'Review Stock OUT'
                  : 'Review Stock Adjustment'}
              </button>
            </div>
          </form>
        </div>

        {/* Recent Movements Sidebar */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Recent Stock Movements</h3>
            <Link to="/inventory/transactions" className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">
              View all
            </Link>
          </div>

          <div className="divide-y divide-slate-100">
            {recentTransactions.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs">
                <Package className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                No transactions yet
              </div>
            ) : (
              recentTransactions.map((tx) => (
                <div key={tx.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 truncate">{tx.product_name}</span>
                    <span
                      className={`text-xs font-mono font-bold ${
                        tx.quantity_change > 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {tx.quantity_change > 0 ? `+${tx.quantity_change}` : tx.quantity_change}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {tx.movement_category || tx.transaction_type} · {tx.previous_quantity} → {tx.new_quantity}
                    </span>
                    <span>{new Date(tx.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {isConfirmModalOpen && selectedProduct && (
        <Modal
          isOpen={isConfirmModalOpen}
          onClose={() => !isSubmitting && setIsConfirmModalOpen(false)}
          title={`Confirm Stock ${activeTab}`}
          maxWidth="sm"
        >
          <div className="space-y-4">
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4 text-amber-600" />
                <span>Verify Operation Details</span>
              </div>
              <p>
                You are about to update <strong>{selectedProduct.name}</strong> ({selectedProduct.sku}).
              </p>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 text-xs space-y-2 border border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500">Operation:</span>
                <span className="font-semibold text-slate-900">
                  {activeTab === 'IN' ? `Stock IN (${inType})` : activeTab === 'OUT' ? `Stock OUT (${outType})` : 'Physical Stock Adjustment'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Quantity Change:</span>
                <span className={`font-bold ${effectiveChange > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {effectiveChange > 0 ? `+${effectiveChange}` : effectiveChange} units
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Stock Balance:</span>
                <span className="font-bold text-slate-900">
                  {currentStock} → {projectedStock} units
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Reason:</span>
                <span className="font-medium text-slate-800 text-right">{reason.trim()}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                disabled={isSubmitting}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteOperation}
                disabled={isSubmitting}
                className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs disabled:opacity-50"
              >
                {isSubmitting ? 'Saving...' : 'Confirm Operation'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
