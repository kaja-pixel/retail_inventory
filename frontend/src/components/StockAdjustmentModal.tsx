import React, { useState, useEffect } from 'react';
import { Modal } from './Modal.js';
import { Alert } from './Alert.js';
import { api, getApiErrorMessage } from '../services/api.js';
import { Product } from '../types/index.js';
import { ArrowRight, ArrowDownCircle, ArrowUpCircle, SlidersHorizontal, CheckCircle2 } from 'lucide-react';

interface StockAdjustmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  onSuccess: () => void;
  initialOperation?: 'IN' | 'OUT' | 'ADJUSTMENT';
}

type OperationMode = 'IN' | 'OUT' | 'ADJUSTMENT';

export const StockAdjustmentModal: React.FC<StockAdjustmentModalProps> = ({
  isOpen,
  onClose,
  product,
  onSuccess,
  initialOperation = 'IN',
}) => {
  const [operation, setOperation] = useState<OperationMode>(initialOperation);
  const [inType, setInType] = useState<'RESTOCK' | 'RETURN'>('RESTOCK');
  const [outType, setOutType] = useState<'SALE' | 'DAMAGE' | 'LOSS'>('SALE');
  const [quantity, setQuantity] = useState<string>('1');
  const [actualStock, setActualStock] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [isConfirming, setIsConfirming] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (product && isOpen) {
      setOperation(initialOperation);
      setQuantity('1');
      setActualStock(String(product.stock_quantity));
      setReason('');
      setNotes('');
      setError('');
      setIsConfirming(false);
    }
  }, [product, isOpen, initialOperation]);

  if (!product) return null;

  const currentStock = Number(product.stock_quantity);
  const qtyNum = parseInt(quantity, 10);
  const actualNum = parseInt(actualStock, 10);

  let effectiveChange = 0;
  let projectedStock = currentStock;

  if (operation === 'IN') {
    effectiveChange = Number.isNaN(qtyNum) ? 0 : Math.abs(qtyNum);
    projectedStock = currentStock + effectiveChange;
  } else if (operation === 'OUT') {
    effectiveChange = Number.isNaN(qtyNum) ? 0 : -Math.abs(qtyNum);
    projectedStock = currentStock + effectiveChange;
  } else {
    projectedStock = Number.isNaN(actualNum) ? currentStock : actualNum;
    effectiveChange = projectedStock - currentStock;
  }

  const validateForm = (): boolean => {
    setError('');
    if (operation === 'IN' || operation === 'OUT') {
      if (Number.isNaN(qtyNum) || qtyNum <= 0 || !Number.isInteger(Number(quantity))) {
        setError('Quantity must be a positive whole number.');
        return false;
      }
      if (operation === 'OUT' && qtyNum > currentStock) {
        setError(`Cannot deduct ${qtyNum} units. Current stock is only ${currentStock}.`);
        return false;
      }
    } else {
      if (actualStock.trim() === '' || Number.isNaN(actualNum) || actualNum < 0 || !Number.isInteger(Number(actualStock))) {
        setError('Actual physical stock must be a non-negative whole number (0 or greater).');
        return false;
      }
      if (effectiveChange === 0) {
        setError(`Actual physical stock is already ${currentStock} units (no adjustment needed).`);
        return false;
      }
    }

    if (reason.trim().length < 2) {
      setError('Please provide a reason (at least 2 characters).');
      return false;
    }

    return true;
  };

  const handleReviewClick = (e: React.FormEvent) => {
    e.preventDefault();
    if (validateForm()) {
      setIsConfirming(true);
    }
  };

  const handleConfirmSubmit = async () => {
    setError('');
    setIsSubmitting(true);
    try {
      if (operation === 'IN') {
        await api.post('/inventory/stock-in', {
          productId: product.id,
          quantity: qtyNum,
          transactionType: inType,
          reason: reason.trim(),
          notes: notes.trim() || undefined,
        });
      } else if (operation === 'OUT') {
        await api.post('/inventory/stock-out', {
          productId: product.id,
          quantity: qtyNum,
          transactionType: outType,
          reason: reason.trim(),
          notes: notes.trim() || undefined,
        });
      } else {
        await api.post('/inventory/stock-adjustment', {
          productId: product.id,
          actualQuantity: actualNum,
          reason: reason.trim(),
          notes: notes.trim() || undefined,
        });
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err));
      setIsConfirming(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchOperation = (nextOp: OperationMode) => {
    setOperation(nextOp);
    setError('');
    setIsConfirming(false);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Inventory Stock Operation" maxWidth="md">
      <div className="space-y-4">
        {error && <Alert type="error" message={error} onClose={() => setError('')} />}

        {/* Product Brief Banner */}
        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
          <div>
            <h4 className="text-sm font-semibold text-slate-800">{product.name}</h4>
            <p className="text-xs text-slate-500 font-mono">SKU: {product.sku}</p>
          </div>
          <div className="text-right">
            <span className="text-xs text-slate-500 block">Current Stock</span>
            <span className="text-sm font-bold text-slate-800">{currentStock} units</span>
          </div>
        </div>

        {/* Operation Mode Tabs */}
        <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => switchOperation('IN')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
              operation === 'IN'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowDownCircle className="w-3.5 h-3.5" />
            <span>Stock IN</span>
          </button>
          <button
            type="button"
            onClick={() => switchOperation('OUT')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
              operation === 'OUT'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowUpCircle className="w-3.5 h-3.5" />
            <span>Stock OUT</span>
          </button>
          <button
            type="button"
            onClick={() => switchOperation('ADJUSTMENT')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
              operation === 'ADJUSTMENT'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Adjustment</span>
          </button>
        </div>

        {isConfirming ? (
          <div className="space-y-4">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4 text-amber-600" />
                <span>Confirm Stock {operation}</span>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                Please verify the stock update before committing it to the inventory ledger:
              </p>
              <div className="bg-white/80 rounded-lg p-3 text-xs space-y-1.5 border border-amber-100">
                <div className="flex justify-between">
                  <span className="text-slate-500">Operation:</span>
                  <span className="font-semibold text-slate-800">
                    {operation === 'IN' ? `Stock IN (${inType})` : operation === 'OUT' ? `Stock OUT (${outType})` : 'Physical Stock Adjustment'}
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
                  <span className="text-slate-500 shrink-0">Reason:</span>
                  <span className="font-medium text-slate-800 text-right">{reason.trim()}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsConfirming(false)}
                disabled={isSubmitting}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Back to Edit
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                disabled={isSubmitting}
                className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs disabled:opacity-50 transition-colors"
              >
                {isSubmitting ? 'Processing...' : 'Confirm & Save'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleReviewClick} className="space-y-4">
            {operation === 'IN' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Stock IN Category
                  </label>
                  <select
                    value={inType}
                    onChange={(e) => setInType(e.target.value as 'RESTOCK' | 'RETURN')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="RESTOCK">Supplier Restock / Purchase Order</option>
                    <option value="RETURN">Customer Return</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantity Received (+)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>
              </>
            )}

            {operation === 'OUT' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Stock OUT Category
                  </label>
                  <select
                    value={outType}
                    onChange={(e) => setOutType(e.target.value as 'SALE' | 'DAMAGE' | 'LOSS')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="SALE">Sales Order / Issued</option>
                    <option value="DAMAGE">Damaged Goods</option>
                    <option value="LOSS">Loss / Shrinkage</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantity to Issue / Deduct (-)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={currentStock > 0 ? currentStock : undefined}
                    step="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>
              </>
            )}

            {operation === 'ADJUSTMENT' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Actual Physical Stock Count
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={actualStock}
                  onChange={(e) => setActualStock(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  required
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Enter the verified physical count. Variance ({effectiveChange >= 0 ? `+${effectiveChange}` : effectiveChange} units) is computed automatically.
                </p>
              </div>
            )}

            {/* Projected Stock Preview */}
            <div className="p-3 bg-indigo-50/60 rounded-xl border border-indigo-100 flex items-center justify-between text-xs">
              <span className="text-indigo-900 font-medium">Stock Projection:</span>
              <div className="flex items-center gap-2 font-bold text-indigo-950">
                <span>{currentStock}</span>
                <ArrowRight className="w-3.5 h-3.5 text-indigo-500" />
                <span className={projectedStock < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                  {projectedStock} units
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  ({effectiveChange >= 0 ? `+${effectiveChange}` : effectiveChange})
                </span>
              </div>
            </div>

            {/* Reason */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reason <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder={
                  operation === 'IN'
                    ? 'e.g. Received supplier purchase order #PO-204'
                    : operation === 'OUT'
                    ? 'e.g. Retail sale order #SO-109'
                    : 'e.g. Monthly physical cycle count reconciliation'
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            {/* Optional Notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Additional Notes (Optional)
              </label>
              <textarea
                rows={2}
                placeholder="Additional context or invoice reference numbers..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 resize-none"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={projectedStock < 0}
                className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Review & Confirm
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};
