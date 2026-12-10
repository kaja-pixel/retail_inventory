import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { resetTestDb } from './helpers/dbSetup.js';
import { getAdminToken, getStaffToken } from './helpers/authHelper.js';

const app = createApp();

describe('Inventory & Stock Management API Tests', () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  // TC-INV-20: Successful stock adjustment (Restock)
  it('TC-INV-20: should successfully restock inventory and record transaction', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000001'; // Stock starts at 45

    const res = await request(app)
      .post('/api/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        transactionType: 'RESTOCK',
        quantityChange: 15,
        reason: 'Shipment received from supplier',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.updatedStock).toBe(60);
    expect(res.body.data.transaction.transaction_type).toBe('RESTOCK');
    expect(res.body.data.transaction.quantity_change).toBe(15);
  });

  // TC-INV-21: Invalid stock adjustment (exceeding stock deduction)
  it('TC-INV-21: should reject stock deduction greater than available quantity with 400 Bad Request', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000002'; // Stock is 8

    const res = await request(app)
      .post('/api/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        transactionType: 'DAMAGE',
        quantityChange: -50, // exceeds current stock 8
        reason: 'Water leak damaged warehouse pallet',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/cannot decrease stock/i);
  });

  // TC-INV-22: Inventory transaction record creation
  it('TC-INV-22: should create and retrieve inventory transaction history for a product', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000004';

    // Perform an adjustment
    await request(app)
      .post('/api/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        transactionType: 'RESTOCK',
        quantityChange: 10,
        reason: 'Replenishment',
      });

    // Fetch transactions
    const res = await request(app)
      .get(`/api/inventory/transactions?productId=${productId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.transactions.length).toBeGreaterThanOrEqual(2); // INITIAL + RESTOCK
    expect(res.body.data.transactions[0].reason).toBe('Replenishment');
  });

  // TC-INV-23: Low-stock identification
  it('TC-INV-23: should accurately identify low-stock products', async () => {
    const staffToken = await getStaffToken();

    const res = await request(app)
      .get('/api/inventory/low-stock')
      .set('Authorization', `Bearer ${staffToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);

    // Each product must have stock_quantity <= low_stock_threshold
    res.body.data.forEach((prod: any) => {
      expect(prod.stock_quantity).toBeLessThanOrEqual(prod.low_stock_threshold);
    });
  });

  // TC-INV-24: Out-of-stock identification
  it('TC-INV-24: should accurately identify out-of-stock products', async () => {
    const staffToken = await getStaffToken();

    const res = await request(app)
      .get('/api/products?stockStatus=OUT_OF_STOCK')
      .set('Authorization', `Bearer ${staffToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.products.length).toBeGreaterThan(0);
    res.body.data.products.forEach((prod: any) => {
      expect(prod.stock_quantity).toBe(0);
      expect(prod.stock_status).toBe('OUT_OF_STOCK');
    });
  });

  // DAY4-INV-01: Stock IN operation
  it('DAY4-INV-01: should add stock via /stock-in and reject invalid non-positive quantities', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000001'; // Stock starts at 45

    const invalidRes = await request(app)
      .post('/api/inventory/stock-in')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, quantity: 0, reason: 'Invalid zero receipt' });
    expect(invalidRes.status).toBe(400);

    const validRes = await request(app)
      .post('/api/inventory/stock-in')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        quantity: 12,
        transactionType: 'RESTOCK',
        reason: 'Supplier PO #1001',
      });

    expect(validRes.status).toBe(200);
    expect(validRes.body.data.previousStock).toBe(45);
    expect(validRes.body.data.updatedStock).toBe(57);
    expect(validRes.body.data.transaction.movement_category).toBe('IN');
    expect(validRes.body.data.transaction.quantity_change).toBe(12);
  });

  // DAY4-INV-02: Stock OUT operation & insufficient stock guard
  it('DAY4-INV-02: should deduct stock via /stock-out and prevent negative stock', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000002'; // Stock starts at 8

    const failRes = await request(app)
      .post('/api/inventory/stock-out')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        quantity: 20,
        transactionType: 'SALE',
        reason: 'Oversold order',
      });
    expect(failRes.status).toBe(400);
    expect(failRes.body.message).toMatch(/cannot decrease stock/i);

    const okRes = await request(app)
      .post('/api/inventory/stock-out')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        quantity: 3,
        transactionType: 'SALE',
        reason: 'Retail counter sale',
      });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.previousStock).toBe(8);
    expect(okRes.body.data.updatedStock).toBe(5);
    expect(okRes.body.data.transaction.movement_category).toBe('OUT');
    expect(okRes.body.data.transaction.quantity_change).toBe(-3);
  });

  // DAY4-INV-03: Physical Stock Adjustment operation
  it('DAY4-INV-03: should reconcile physical stock via /stock-adjustment and reject negative or zero-change counts', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000001'; // Stock starts at 45

    const zeroChangeRes = await request(app)
      .post('/api/inventory/stock-adjustment')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        actualQuantity: 45,
        reason: 'Cycle count matched',
      });
    expect(zeroChangeRes.status).toBe(400);

    const negRes = await request(app)
      .post('/api/inventory/stock-adjustment')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        actualQuantity: -2,
        reason: 'Invalid negative count',
      });
    expect(negRes.status).toBe(400);

    const adjustRes = await request(app)
      .post('/api/inventory/stock-adjustment')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        actualQuantity: 40,
        reason: 'Physical shelf count audit',
      });

    expect(adjustRes.status).toBe(200);
    expect(adjustRes.body.data.previousStock).toBe(45);
    expect(adjustRes.body.data.updatedStock).toBe(40);
    expect(adjustRes.body.data.quantityChange).toBe(-5);
    expect(adjustRes.body.data.transaction.transaction_type).toBe('ADJUSTMENT');
  });

  // DAY4-INV-04: Concurrent row-locking safety (FOR UPDATE)
  it('DAY4-INV-04: should prevent negative stock under concurrent stock-out requests via FOR UPDATE locking', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000002'; // Stock starts at 8

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/inventory/stock-out')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productId, quantity: 6, reason: 'Concurrent order A' }),
      request(app)
        .post('/api/inventory/stock-out')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productId, quantity: 6, reason: 'Concurrent order B' }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 400]);

    const prodRes = await request(app)
      .get(`/api/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(prodRes.status).toBe(200);
    expect(prodRes.body.data.stock_quantity).toBe(2);
  });

  // DAY4-INV-05: Transaction history search, grouped filtering, and sorting
  it('DAY4-INV-05: should support search, grouped IN/OUT filtering, and sorting on /transactions', async () => {
    const adminToken = await getAdminToken();
    const productId = 'a0000000-0000-0000-0000-000000000004'; // Stock starts at 60

    await request(app)
      .post('/api/inventory/stock-in')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, quantity: 10, reason: 'UniqueSearchTokenAlpha' });

    await request(app)
      .post('/api/inventory/stock-out')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, quantity: 4, reason: 'UniqueSearchTokenBeta' });

    const searchRes = await request(app)
      .get('/api/inventory/transactions?search=UniqueSearchTokenAlpha')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.transactions.length).toBe(1);
    expect(searchRes.body.data.transactions[0].movement_category).toBe('IN');

    const outFilterRes = await request(app)
      .get('/api/inventory/transactions?transactionType=OUT&sortBy=quantity_change&sortOrder=ASC')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(outFilterRes.status).toBe(200);
    expect(outFilterRes.body.data.transactions.length).toBeGreaterThan(0);
    outFilterRes.body.data.transactions.forEach((tx: any) => {
      expect(['SALE', 'DAMAGE', 'LOSS']).toContain(tx.transaction_type);
    });
  });
});
