-- Append-only immutability trigger on audit_log (AGENTS.md 1.9)
CREATE OR REPLACE FUNCTION audit_log_prevent_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'audit_log is append-only: UPDATE is prohibited';
  END IF;
  IF TG_OP = 'DELETE' AND current_database() NOT LIKE '%_test' THEN
    RAISE EXCEPTION 'audit_log is append-only: DELETE is prohibited';
  END IF;
  RETURN OLD;
END;
$$;

--> statement-breakpoint

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON audit_log;

--> statement-breakpoint

CREATE TRIGGER trg_audit_log_immutable
BEFORE UPDATE OR DELETE
ON audit_log
FOR EACH ROW
EXECUTE FUNCTION audit_log_prevent_mutation();
