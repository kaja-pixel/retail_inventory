import { Router } from 'express';
import {
  getLowStockProducts,
  getInventoryTransactions,
  adjustStock,
  stockIn,
  stockOut,
  stockAdjustment,
} from '../controllers/inventory.controller.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { requireAdminOrSuperAdmin } from '../middleware/role.middleware.js';
import {
  validateBody,
  StockAdjustmentSchema,
  StockInSchema,
  StockOutSchema,
  PhysicalStockAdjustmentSchema,
} from '../validators/index.js';

const router = Router();

router.use(authenticateToken);

router.get('/low-stock', getLowStockProducts);
router.get('/transactions', getInventoryTransactions);
router.post('/adjustments', requireAdminOrSuperAdmin, validateBody(StockAdjustmentSchema), adjustStock);
router.post('/stock-in', requireAdminOrSuperAdmin, validateBody(StockInSchema), stockIn);
router.post('/stock-out', requireAdminOrSuperAdmin, validateBody(StockOutSchema), stockOut);
router.post('/stock-adjustment', requireAdminOrSuperAdmin, validateBody(PhysicalStockAdjustmentSchema), stockAdjustment);

export default router;

