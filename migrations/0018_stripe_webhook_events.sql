CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id VARCHAR(255) NOT NULL PRIMARY KEY,
  event_type VARCHAR(120) NOT NULL,
  livemode BOOLEAN NOT NULL DEFAULT FALSE,
  event_created_at DATETIME NOT NULL,
  status ENUM('received', 'processed', 'failed') NOT NULL DEFAULT 'received',
  received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  processed_at DATETIME(3) NULL,
  INDEX idx_stripe_webhook_events_status_received (status, received_at),
  INDEX idx_stripe_webhook_events_type_created (event_type, event_created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
