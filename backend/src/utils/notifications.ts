import { query } from '../config/db.js';

export interface CreateNotificationParams {
  userId?: string | null;
  type: 'LOW_STOCK' | 'OUT_OF_STOCK' | 'PRODUCT_CREATED' | 'PRODUCT_UPDATED' | 'STOCK_ADJUSTED' | 'SYSTEM_ALERT';
  title: string;
  message: string;
  link?: string;
  deduplicate?: boolean;
}

export const createNotification = async (params: CreateNotificationParams): Promise<void> => {
  if (params.deduplicate) {
    const checkSql = `
      SELECT id FROM notifications
      WHERE type = $1
        AND is_resolved = false
        AND (title = $2 OR (link IS NOT NULL AND link = $3))
      LIMIT 1
    `;
    const existing = await query(checkSql, [params.type, params.title, params.link || '']);
    if (existing.rows.length > 0) {
      return;
    }
  }

  const sql = `
    INSERT INTO notifications (user_id, type, title, message, link)
    VALUES ($1, $2, $3, $4, $5)
  `;
  await query(sql, [
    params.userId || null,
    params.type,
    params.title,
    params.message,
    params.link || null,
  ]);
};

/**
 * Resolves active stock notifications of the specified types for a product.
 */
const resolveStockNotifications = async (
  product: { id: string; sku: string },
  types: Array<'LOW_STOCK' | 'OUT_OF_STOCK'>,
  resolutionNote: string
): Promise<void> => {
  const productLink = `/products/${product.id}`;
  const skuPattern = `%${product.sku}%`;

  const sql = `
    UPDATE notifications
    SET
      is_resolved = true,
      resolved_at = NOW(),
      is_read = true,
      title = CASE
        WHEN title LIKE '[Resolved] %' THEN title
        ELSE '[Resolved] ' || title
      END,
      message = CASE
        WHEN message LIKE '%(Resolved:%' OR message LIKE '%(Superseded:%' THEN message
        ELSE message || ' ' || $4
      END
    WHERE type = ANY($1::varchar[])
      AND is_resolved = false
      AND (link = $2 OR (link = '/products' AND message ILIKE $3))
  `;
  await query(sql, [types, productLink, skuPattern, resolutionNote]);
};

/**
 * Checks product stock level and creates, updates, or resolves low-stock and
 * out-of-stock notifications without generating duplicates.
 */
export const checkAndNotifyStockLevel = async (product: {
  id: string;
  name: string;
  sku: string;
  stock_quantity: number;
  low_stock_threshold: number;
}): Promise<void> => {
  const productLink = `/products/${product.id}`;

  if (product.stock_quantity === 0) {
    // Supersede any open LOW_STOCK alerts for this product
    await resolveStockNotifications(
      product,
      ['LOW_STOCK'],
      '(Superseded: product is now out of stock.)'
    );

    await createNotification({
      type: 'OUT_OF_STOCK',
      title: `Out of Stock: ${product.name}`,
      message: `Product SKU ${product.sku} is completely out of stock (0 units). Restock immediately.`,
      link: productLink,
      deduplicate: true,
    });
  } else if (product.stock_quantity <= product.low_stock_threshold) {
    // Resolve any open OUT_OF_STOCK alerts if partially replenished
    await resolveStockNotifications(
      product,
      ['OUT_OF_STOCK'],
      `(Resolved: stock partially replenished to ${product.stock_quantity} units.)`
    );

    const updatedMessage = `Product SKU ${product.sku} has reached low stock level: ${product.stock_quantity} units remaining (Threshold: ${product.low_stock_threshold}).`;

    // Update existing unresolved LOW_STOCK notification in place instead of creating a duplicate
    const existing = await query(
      `SELECT id FROM notifications
       WHERE type = 'LOW_STOCK' AND is_resolved = false AND link = $1
       LIMIT 1`,
      [productLink]
    );

    if (existing.rows.length > 0) {
      await query(
        `UPDATE notifications
         SET title = $1, message = $2
         WHERE id = $3`,
        [`Low Stock Alert: ${product.name}`, updatedMessage, existing.rows[0].id]
      );
    } else {
      await createNotification({
        type: 'LOW_STOCK',
        title: `Low Stock Alert: ${product.name}`,
        message: updatedMessage,
        link: productLink,
        deduplicate: true,
      });
    }
  } else {
    // Stock restored above threshold: resolve all open LOW_STOCK / OUT_OF_STOCK alerts
    await resolveStockNotifications(
      product,
      ['LOW_STOCK', 'OUT_OF_STOCK'],
      `(Resolved: stock restored to ${product.stock_quantity} units.)`
    );
  }
};
