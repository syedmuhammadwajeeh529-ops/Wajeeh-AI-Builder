ALTER TABLE deployments
  ADD COLUMN rollback_of_deployment_id VARCHAR(128) NULL AFTER artifact_id,
  ADD KEY idx_deployments_rollback_owner (rollback_of_deployment_id, owner_id),
  ADD CONSTRAINT fk_deployments_rollback_target
    FOREIGN KEY (rollback_of_deployment_id) REFERENCES deployments(id) ON DELETE SET NULL;
