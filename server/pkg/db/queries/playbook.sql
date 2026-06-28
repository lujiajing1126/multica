-- name: CreatePlaybook :one
INSERT INTO playbook (workspace_id, name, description, creator_id)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: GetPlaybook :one
SELECT * FROM playbook WHERE id = $1;

-- name: GetPlaybookInWorkspace :one
SELECT * FROM playbook WHERE id = $1 AND workspace_id = $2;

-- name: ListPlaybookSummariesByWorkspace :many
-- List page payload: omit nothing large (description is small) but include
-- stage/role counts so the list can show them without N extra queries.
SELECT
    p.*,
    (SELECT count(*) FROM playbook_stage ps WHERE ps.playbook_id = p.id) AS stage_count,
    (SELECT count(*) FROM playbook_role pr WHERE pr.playbook_id = p.id) AS role_count
FROM playbook p
WHERE p.workspace_id = $1 AND p.archived_at IS NULL
ORDER BY p.name ASC;

-- name: UpdatePlaybook :one
UPDATE playbook SET
    name = COALESCE(sqlc.narg('name'), name),
    description = COALESCE(sqlc.narg('description'), description),
    updated_at = now()
WHERE id = $1
RETURNING *;

-- name: DeletePlaybook :execrows
DELETE FROM playbook WHERE id = $1 AND workspace_id = $2;

-- name: ListPlaybookRoles :many
SELECT * FROM playbook_role WHERE playbook_id = $1 ORDER BY name ASC;

-- name: GetPlaybookRole :one
SELECT * FROM playbook_role WHERE id = $1 AND playbook_id = $2;

-- name: CreatePlaybookRole :one
INSERT INTO playbook_role (playbook_id, name, description)
VALUES ($1, $2, $3)
RETURNING *;

-- name: UpdatePlaybookRole :one
UPDATE playbook_role SET
    name = COALESCE(sqlc.narg('name'), name),
    description = COALESCE(sqlc.narg('description'), description)
WHERE id = $1 AND playbook_id = $2
RETURNING *;

-- name: DeletePlaybookRole :execrows
DELETE FROM playbook_role WHERE id = $1 AND playbook_id = $2;

-- name: ListPlaybookStages :many
-- Ordered stages with the resolved role name (NULL when the stage has no role).
SELECT ps.*, pr.name AS role_name
FROM playbook_stage ps
LEFT JOIN playbook_role pr ON pr.id = ps.role_id
WHERE ps.playbook_id = $1
ORDER BY ps.position ASC;

-- name: GetPlaybookStage :one
SELECT * FROM playbook_stage WHERE id = $1 AND playbook_id = $2;

-- name: MaxPlaybookStagePosition :one
SELECT COALESCE(MAX(position), 0)::int AS max_position
FROM playbook_stage WHERE playbook_id = $1;

-- name: CreatePlaybookStage :one
INSERT INTO playbook_stage (playbook_id, position, name, instructions, exit_criteria, role_id)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: UpdatePlaybookStage :one
UPDATE playbook_stage SET
    name = COALESCE(sqlc.narg('name'), name),
    instructions = COALESCE(sqlc.narg('instructions'), instructions),
    exit_criteria = COALESCE(sqlc.narg('exit_criteria'), exit_criteria),
    role_id = CASE WHEN sqlc.arg('set_role')::bool THEN sqlc.narg('role_id') ELSE role_id END,
    updated_at = now()
WHERE id = $1 AND playbook_id = $2
RETURNING *;

-- name: DeletePlaybookStage :execrows
DELETE FROM playbook_stage WHERE id = $1 AND playbook_id = $2;

-- name: SetPlaybookStagePosition :exec
UPDATE playbook_stage SET position = $3, updated_at = now()
WHERE id = $1 AND playbook_id = $2;
