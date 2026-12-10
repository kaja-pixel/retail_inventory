-- ==============================================================================
-- Migration 001: Day 4 Notification Resolution Tracking
-- Adds is_resolved and resolved_at columns to notifications table so low-stock
-- and out-of-stock alerts can be resolved cleanly when stock is replenished.
-- ==============================================================================

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS is_resolved BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_notifications_active_stock
  ON notifications(type, link, is_resolved);
