export const integrationHistoryProtectionMigration = `
ALTER TABLE meridian.integration_records
  ADD CONSTRAINT meridian_integration_records_scope_identity
  UNIQUE (workspace_id, id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource);
ALTER TABLE meridian.integration_record_history
  ADD CONSTRAINT meridian_integration_history_record_scope_fk
  FOREIGN KEY (workspace_id, record_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource)
  REFERENCES meridian.integration_records
    (workspace_id, id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource);
CREATE FUNCTION meridian.reject_integration_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Integration record history is append-only' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER meridian_integration_record_history_no_mutation
  BEFORE UPDATE OR DELETE ON meridian.integration_record_history
  FOR EACH ROW EXECUTE FUNCTION meridian.reject_integration_history_mutation();
`;

// The guarded down migration removes enforcement only when every integration table is empty.
export const integrationHistoryProtectionRollbackSql = `
DROP TRIGGER meridian_integration_record_history_no_mutation ON meridian.integration_record_history;
DROP FUNCTION meridian.reject_integration_history_mutation();
ALTER TABLE meridian.integration_record_history
  DROP CONSTRAINT meridian_integration_history_record_scope_fk;
ALTER TABLE meridian.integration_records
  DROP CONSTRAINT meridian_integration_records_scope_identity;
`;
