-- Extend issue.origin_type to allow playbook-applied child issues to be stamped
-- with origin_type='playbook' + origin_id=<playbook.id>. The apply flow creates
-- one staged child per playbook stage and uses this to mark provenance.
ALTER TABLE issue DROP CONSTRAINT IF EXISTS issue_origin_type_check;
ALTER TABLE issue ADD CONSTRAINT issue_origin_type_check
    CHECK (origin_type IN ('autopilot', 'quick_create', 'playbook'));
