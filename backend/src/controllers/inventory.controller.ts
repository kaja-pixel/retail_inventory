import { Response, NextFunction } from 'express';
import { query, getClient } from '../config/db.js';
import { logAudit } from '../utils/audit.js';
import { checkAndNotifyStockLevel, createNotification } from '../utils/notifications.js';
import { AuthenticatedRequest } from '../types/index.js';

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

type StockTxType = 'RESTOCK' | 'DAMAGE' | 'LOSS' | 'SALE' | 'RETURN' | 'ADJUSTMENT';

interface ExecuteStockOperationParams {
  req: AuthenticatedRequest;
  res: Response;
  next: NextFunction;
  productId: string;
  transactionType: StockTxType;
  quantityChange?: number;
  actualQuantity?: number;
  reason: string;
  notes?: string | null;
  operationLabel: 'IN' | 'OUT' | 'ADJUSTMENT';
}

const getMovementCategory = (type: string): 'IN' | 'OUT' | 'ADJUSTMENT' | 'INITIAL' => {
  if (['RESTOCK', 'RETURN'].includes(type)) return 'IN';
  if (['SALE', 'DAMAGE', 'LOSS'].includes(type)) return 'OUT';
  if (type === 'INITIAL') return 'INITIAL';
  return 'ADJUSTMENT';
};

export const getLowStockProducts = async (
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const sql = `
      SELECT 
        p.id,
        p.name,
        p.sku,
        p.category_id,
        c.name as category_name,
        p.unit_price,
        p.stock_quantity,
        p.low_stock_threshold,
        CASE 
          WHEN p.stock_quantity = 0 THEN 'OUT_OF_STOCK'
          ELSE 'LOW_STOCK'
        END as stock_status
      FROM products p
      JOIN categories c ON p.category_id = c.id
      WHERE p.stock_quantity <= p.low_stock_threshold
      ORDER BY p.stock_quantity ASC, p.name ASC
    `;
    const result = await query(sql);
    res.status(200).json({
      success: true,
      data: result.rows,
    });
  } catch (error) {
    next(error);
  }
};

export const getInventoryTransactions = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
    const limit = Math.max(1, Math.min(100, parseInt((req.query.limit as string) || '15', 10)));
    const offset = (page - 1) * limit;

    const productId = (req.query.productId as string) || '';
    const transactionType = ((req.query.transactionType as string) || '').trim().toUpperCase();
    const search = ((req.query.search as string) || '').trim();
    const startDate = ((req.query.startDate as string) || '').trim();
    const endDate = ((req.query.endDate as string) || '').trim();

    const sortByParam = ((req.query.sortBy as string) || 'created_at').toLowerCase();
    const sortOrderParam = ((req.query.sortOrder as string) || 'DESC').toUpperCase();

    const allowedSortFields: Record<string, string> = {
      created_at: 't.created_at',
      product_name: 'p.name',
      product_sku: 'p.sku',
      transaction_type: 't.transaction_type',
      quantity_change: 't.quantity_change',
      previous_quantity: 't.previous_quantity',
      new_quantity: 't.new_quantity',
      user_name: 'u.full_name',
    };
    const sortColumn = allowedSortFields[sortByParam] || 't.created_at';
    const sortOrder = sortOrderParam === 'ASC' ? 'ASC' : 'DESC';

    const conditions: string[] = [];
    const params: any[] = [];

    if (productId) {
      if (UUID_REGEX.test(productId)) {
        params.push(productId);
        conditions.push(`t.product_id = $${params.length}`);
      } else {
        conditions.push('1 = 0');
      }
    }

    if (transactionType && transactionType !== 'ALL') {
      if (transactionType === 'IN') {
        conditions.push(`t.transaction_type IN ('RESTOCK', 'RETURN')`);
      } else if (transactionType === 'OUT') {
        conditions.push(`t.transaction_type IN ('SALE', 'DAMAGE', 'LOSS')`);
      } else {
        params.push(transactionType);
        conditions.push(`t.transaction_type = $${params.length}`);
      }
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR COALESCE(t.reason, '') ILIKE $${params.length} OR COALESCE(t.notes, '') ILIKE $${params.length} OR COALESCE(u.full_name, '') ILIKE $${params.length})`
      );
    }

    if (startDate && !Number.isNaN(Date.parse(startDate))) {
      params.push(startDate);
      conditions.push(`t.created_at >= $${params.length}::date`);
    }

    if (endDate && !Number.isNaN(Date.parse(endDate))) {
      params.push(endDate);
      conditions.push(`t.created_at < ($${params.length}::date + INTERVAL '1 day')`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `
      SELECT COUNT(*)
      FROM inventory_transactions t
      JOIN products p ON t.product_id = p.id
      LEFT JOIN users u ON t.user_id = u.id
      ${whereClause}
    `;
    const countRes = await query(countSql, params);
    const totalItems = parseInt(countRes.rows[0].count, 10);
    const totalPages = Math.ceil(totalItems / limit);

    const dataSql = `
      SELECT 
        t.id,
        t.product_id,
        p.name as product_name,
        p.sku as product_sku,
        t.user_id,
        u.full_name as user_name,
        t.transaction_type,
        CASE
          WHEN t.transaction_type IN ('RESTOCK', 'RETURN') THEN 'IN'
          WHEN t.transaction_type IN ('SALE', 'DAMAGE', 'LOSS') THEN 'OUT'
          WHEN t.transaction_type = 'INITIAL' THEN 'INITIAL'
          ELSE 'ADJUSTMENT'
        END as movement_category,
        t.quantity_change,
        t.previous_quantity,
        t.new_quantity,
        t.reason,
        t.notes,
        t.created_at
      FROM inventory_transactions t
      JOIN products p ON t.product_id = p.id
      LEFT JOIN users u ON t.user_id = u.id
      ${whereClause}
      ORDER BY ${sortColumn} ${sortOrder}, t.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const dataParams = [...params, limit, offset];
    const dataRes = await query(dataSql, dataParams);

    res.status(200).json({
      success: true,
      data: {
        transactions: dataRes.rows,
        pagination: {
          currentPage: page,
          totalPages,
          totalItems,
          limit,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

const executeStockOperation = async ({
  req,
  res,
  next,
  productId,
  transactionType,
  quantityChange,
  actualQuantity,
  reason,
  notes,
  operationLabel,
}: ExecuteStockOperationParams): Promise<void> => {
  if (!UUID_REGEX.test(productId)) {
    res.status(404).json({ success: false, message: 'Product not found' });
    return;
  }

  // Validate directional consistency before acquiring a lock
  if (['RESTOCK', 'RETURN'].includes(transactionType) && (quantityChange === undefined || quantityChange <= 0)) {
    res.status(400).json({
      success: false,
      message: `Quantity change for ${transactionType} must be a positive number.`,
    });
    return;
  }

  if (['DAMAGE', 'LOSS', 'SALE'].includes(transactionType) && (quantityChange === undefined || quantityChange === 0)) {
    res.status(400).json({
      success: false,
      message: `Quantity for ${transactionType} must be a non-zero integer.`,
    });
    return;
  }

  const client = await getClient();
  let txStarted = false;

  try {
    const userId = req.user?.id;
    await client.query('BEGIN');
    txStarted = true;

    // 1. Lock product row to prevent concurrent race conditions
    const productRes = await client.query(
      'SELECT id, name, sku, stock_quantity, low_stock_threshold FROM products WHERE id = $1 FOR UPDATE',
      [productId]
    );

    if (productRes.rows.length === 0) {
      await client.query('ROLLBACK');
      txStarted = false;
      res.status(404).json({ success: false, message: 'Product not found' });
      return;
    }

    const product = productRes.rows[0];
    const previousQuantity = Number(product.stock_quantity);

    let effectiveChange: number;
    if (actualQuantity !== undefined) {
      effectiveChange = actualQuantity - previousQuantity;
      if (effectiveChange === 0) {
        await client.query('ROLLBACK');
        txStarted = false;
        res.status(400).json({
          success: false,
          message: `Actual physical stock (${actualQuantity}) already matches current stock (${previousQuantity}).`,
        });
        return;
      }
    } else if (['DAMAGE', 'LOSS', 'SALE'].includes(transactionType)) {
      effectiveChange = quantityChange! > 0 ? -quantityChange! : quantityChange!;
    } else if (['RESTOCK', 'RETURN'].includes(transactionType)) {
      effectiveChange = Math.abs(quantityChange!);
    } else {
      effectiveChange = quantityChange!;
    }

    const newQuantity = previousQuantity + effectiveChange;

    if (newQuantity < 0) {
      await client.query('ROLLBACK');
      txStarted = false;
      res.status(400).json({
        success: false,
        message: `Cannot decrease stock by ${Math.abs(effectiveChange)}. Current stock is only ${previousQuantity} units.`,
      });
      return;
    }

    // 2. Update product stock
    await client.query(
      'UPDATE products SET stock_quantity = $1, updated_by = $2, updated_at = NOW() WHERE id = $3',
      [newQuantity, userId, productId]
    );

    // 3. Record inventory transaction atomically
    const txSql = `
      INSERT INTO inventory_transactions 
      (product_id, user_id, transaction_type, quantity_change, previous_quantity, new_quantity, reason, notes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `;
    const txRes = await client.query(txSql, [
      productId,
      userId,
      transactionType,
      effectiveChange,
      previousQuantity,
      newQuantity,
      reason,
      notes || null,
    ]);
    const txRecord = txRes.rows[0];

    await client.query('COMMIT');
    txStarted = false;

    // 4. Log Audit
    await logAudit({
      actorUserId: req.user?.id,
      actorEmail: req.user?.email,
      action: 'STOCK_ADJUSTED',
      entityType: 'INVENTORY',
      entityId: productId,
      details: {
        operation: operationLabel,
        productName: product.name,
        sku: product.sku,
        type: transactionType,
        change: effectiveChange,
        previousQuantity,
        newQuantity,
        reason,
      },
      ipAddress: req.ip,
    });

    // 5. Notify Stock Adjusted
    await createNotification({
      type: 'STOCK_ADJUSTED',
      title: `Stock ${operationLabel === 'IN' ? 'Added' : operationLabel === 'OUT' ? 'Removed' : 'Adjusted'}: ${product.name}`,
      message: `${req.user?.fullName} updated stock (${effectiveChange > 0 ? '+' : ''}${effectiveChange}) from ${previousQuantity} to ${newQuantity} units. Reason: ${reason}.`,
      link: `/products/${productId}`,
    });

    // 6. Check low/out-of-stock notifications (create, deduplicate, or resolve)
    await checkAndNotifyStockLevel({
      id: productId,
      name: product.name,
      sku: product.sku,
      stock_quantity: newQuantity,
      low_stock_threshold: product.low_stock_threshold,
    });

    res.status(200).json({
      success: true,
      message: 'Stock updated successfully',
      data: {
        transaction: {
          ...txRecord,
          movement_category: getMovementCategory(txRecord.transaction_type),
        },
        updatedStock: newQuantity,
        previousStock: previousQuantity,
        quantityChange: effectiveChange,
      },
    });
  } catch (error) {
    if (txStarted) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure on broken client
      }
    }
    next(error);
  } finally {
    client.release();
  }
};

export const adjustStock = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const { productId, transactionType, quantityChange, actualQuantity, reason, notes } = req.body;
  await executeStockOperation({
    req,
    res,
    next,
    productId,
    transactionType,
    quantityChange,
    actualQuantity,
    reason,
    notes,
    operationLabel: getMovementCategory(transactionType) as 'IN' | 'OUT' | 'ADJUSTMENT',
  });
};

export const stockIn = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const { productId, quantity, transactionType = 'RESTOCK', reason, notes } = req.body;
  await executeStockOperation({
    req,
    res,
    next,
    productId,
    transactionType,
    quantityChange: quantity,
    reason,
    notes,
    operationLabel: 'IN',
  });
};

export const stockOut = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const { productId, quantity, transactionType = 'SALE', reason, notes } = req.body;
  await executeStockOperation({
    req,
    res,
    next,
    productId,
    transactionType,
    quantityChange: quantity,
    reason,
    notes,
    operationLabel: 'OUT',
  });
};

export const stockAdjustment = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const { productId, actualQuantity, reason, notes } = req.body;
  await executeStockOperation({
    req,
    res,
    next,
    productId,
    transactionType: 'ADJUSTMENT',
    actualQuantity,
    reason,
    notes,
    operationLabel: 'ADJUSTMENT',
  });
};
