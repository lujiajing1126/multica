package handler

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
	"github.com/multica-ai/multica/server/pkg/protocol"
)

// ── Response types ──────────────────────────────────────────────────────────

type PlaybookResponse struct {
	ID          string  `json:"id"`
	WorkspaceID string  `json:"workspace_id"`
	Name        string  `json:"name"`
	Description string  `json:"description"`
	CreatorID   string  `json:"creator_id"`
	CreatedAt   string  `json:"created_at"`
	UpdatedAt   string  `json:"updated_at"`
	ArchivedAt  *string `json:"archived_at"`
	StageCount  int     `json:"stage_count"`
	RoleCount   int     `json:"role_count"`
}

type PlaybookRoleResponse struct {
	ID          string `json:"id"`
	PlaybookID  string `json:"playbook_id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	CreatedAt   string `json:"created_at"`
}

type PlaybookStageResponse struct {
	ID           string  `json:"id"`
	PlaybookID   string  `json:"playbook_id"`
	Position     int     `json:"position"`
	Name         string  `json:"name"`
	Instructions string  `json:"instructions"`
	ExitCriteria string  `json:"exit_criteria"`
	RoleID       *string `json:"role_id"`
	RoleName     *string `json:"role_name"`
	CreatedAt    string  `json:"created_at"`
	UpdatedAt    string  `json:"updated_at"`
}

// PlaybookDetailResponse is the GET /api/playbooks/{id} payload: the playbook
// plus its declared roles and ordered stages.
type PlaybookDetailResponse struct {
	PlaybookResponse
	Roles  []PlaybookRoleResponse  `json:"roles"`
	Stages []PlaybookStageResponse `json:"stages"`
}

// ── Converters ──────────────────────────────────────────────────────────────

func playbookToResponse(p db.Playbook) PlaybookResponse {
	return PlaybookResponse{
		ID:          uuidToString(p.ID),
		WorkspaceID: uuidToString(p.WorkspaceID),
		Name:        p.Name,
		Description: p.Description,
		CreatorID:   uuidToString(p.CreatorID),
		CreatedAt:   timestampToString(p.CreatedAt),
		UpdatedAt:   timestampToString(p.UpdatedAt),
		ArchivedAt:  timestampToPtr(p.ArchivedAt),
	}
}

func playbookRoleToResponse(r db.PlaybookRole) PlaybookRoleResponse {
	return PlaybookRoleResponse{
		ID:          uuidToString(r.ID),
		PlaybookID:  uuidToString(r.PlaybookID),
		Name:        r.Name,
		Description: r.Description,
		CreatedAt:   timestampToString(r.CreatedAt),
	}
}

func playbookStageToResponse(s db.PlaybookStage) PlaybookStageResponse {
	return PlaybookStageResponse{
		ID:           uuidToString(s.ID),
		PlaybookID:   uuidToString(s.PlaybookID),
		Position:     int(s.Position),
		Name:         s.Name,
		Instructions: s.Instructions,
		ExitCriteria: s.ExitCriteria,
		RoleID:       uuidToPtr(s.RoleID),
		CreatedAt:    timestampToString(s.CreatedAt),
		UpdatedAt:    timestampToString(s.UpdatedAt),
	}
}

func playbookStageRowToResponse(s db.ListPlaybookStagesRow) PlaybookStageResponse {
	return PlaybookStageResponse{
		ID:           uuidToString(s.ID),
		PlaybookID:   uuidToString(s.PlaybookID),
		Position:     int(s.Position),
		Name:         s.Name,
		Instructions: s.Instructions,
		ExitCriteria: s.ExitCriteria,
		RoleID:       uuidToPtr(s.RoleID),
		RoleName:     textToPtr(s.RoleName),
		CreatedAt:    timestampToString(s.CreatedAt),
		UpdatedAt:    timestampToString(s.UpdatedAt),
	}
}

// ── Helpers ─────────────────────────────────────────────────────────────────

// loadPlaybookForUser resolves a playbook scoped to the current workspace.
func (h *Handler) loadPlaybookForUser(w http.ResponseWriter, r *http.Request, id string) (db.Playbook, bool) {
	workspaceID := h.resolveWorkspaceID(r)
	if workspaceID == "" {
		writeError(w, http.StatusBadRequest, "workspace_id is required")
		return db.Playbook{}, false
	}
	playbookUUID, ok := parseUUIDOrBadRequest(w, id, "playbook id")
	if !ok {
		return db.Playbook{}, false
	}
	playbook, err := h.Queries.GetPlaybookInWorkspace(r.Context(), db.GetPlaybookInWorkspaceParams{
		ID:          playbookUUID,
		WorkspaceID: parseUUID(workspaceID),
	})
	if err != nil {
		writeError(w, http.StatusNotFound, "playbook not found")
		return db.Playbook{}, false
	}
	return playbook, true
}

// buildPlaybookDetail loads a playbook's roles + ordered stages into the detail
// response shape.
func (h *Handler) buildPlaybookDetail(ctx context.Context, playbook db.Playbook) (PlaybookDetailResponse, error) {
	detail := PlaybookDetailResponse{
		PlaybookResponse: playbookToResponse(playbook),
		Roles:            []PlaybookRoleResponse{},
		Stages:           []PlaybookStageResponse{},
	}
	roles, err := h.Queries.ListPlaybookRoles(ctx, playbook.ID)
	if err != nil {
		return detail, err
	}
	for _, role := range roles {
		detail.Roles = append(detail.Roles, playbookRoleToResponse(role))
	}
	detail.RoleCount = len(roles)

	stages, err := h.Queries.ListPlaybookStages(ctx, playbook.ID)
	if err != nil {
		return detail, err
	}
	for _, stage := range stages {
		detail.Stages = append(detail.Stages, playbookStageRowToResponse(stage))
	}
	detail.StageCount = len(stages)
	return detail, nil
}

// publishPlaybookUpdated re-broadcasts a playbook:updated event with the
// refreshed detail so connected clients invalidate their cache.
func (h *Handler) publishPlaybookUpdated(ctx context.Context, r *http.Request, playbook db.Playbook) {
	detail, err := h.buildPlaybookDetail(ctx, playbook)
	if err != nil {
		return
	}
	h.publish(protocol.EventPlaybookUpdated, uuidToString(playbook.WorkspaceID), "member", requestUserID(r), map[string]any{
		"playbook": detail,
	})
}

// ── Playbook CRUD ───────────────────────────────────────────────────────────

func (h *Handler) ListPlaybooks(w http.ResponseWriter, r *http.Request) {
	workspaceID := h.resolveWorkspaceID(r)
	rows, err := h.Queries.ListPlaybookSummariesByWorkspace(r.Context(), parseUUID(workspaceID))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list playbooks")
		return
	}
	resp := make([]PlaybookResponse, len(rows))
	for i, row := range rows {
		resp[i] = PlaybookResponse{
			ID:          uuidToString(row.ID),
			WorkspaceID: uuidToString(row.WorkspaceID),
			Name:        row.Name,
			Description: row.Description,
			CreatorID:   uuidToString(row.CreatorID),
			CreatedAt:   timestampToString(row.CreatedAt),
			UpdatedAt:   timestampToString(row.UpdatedAt),
			ArchivedAt:  timestampToPtr(row.ArchivedAt),
			StageCount:  int(row.StageCount),
			RoleCount:   int(row.RoleCount),
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handler) GetPlaybook(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	detail, err := h.buildPlaybookDetail(r.Context(), playbook)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load playbook")
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (h *Handler) CreatePlaybook(w http.ResponseWriter, r *http.Request) {
	workspaceID := h.resolveWorkspaceID(r)
	creatorID, ok := requireUserID(w, r)
	if !ok {
		return
	}
	wsUUID, ok := parseUUIDOrBadRequest(w, workspaceID, "workspace_id")
	if !ok {
		return
	}

	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}

	playbook, err := h.Queries.CreatePlaybook(r.Context(), db.CreatePlaybookParams{
		WorkspaceID: wsUUID,
		Name:        req.Name,
		Description: req.Description,
		CreatorID:   parseUUID(creatorID),
	})
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "a playbook with this name already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create playbook")
		return
	}

	detail, err := h.buildPlaybookDetail(r.Context(), playbook)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load playbook")
		return
	}
	h.publish(protocol.EventPlaybookCreated, workspaceID, "member", creatorID, map[string]any{"playbook": detail})
	writeJSON(w, http.StatusCreated, detail)
}

func (h *Handler) UpdatePlaybook(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}

	var req struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	params := db.UpdatePlaybookParams{ID: playbook.ID}
	if req.Name != nil {
		if *req.Name == "" {
			writeError(w, http.StatusBadRequest, "name cannot be empty")
			return
		}
		params.Name = pgtype.Text{String: *req.Name, Valid: true}
	}
	if req.Description != nil {
		params.Description = pgtype.Text{String: *req.Description, Valid: true}
	}

	updated, err := h.Queries.UpdatePlaybook(r.Context(), params)
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "a playbook with this name already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to update playbook")
		return
	}

	detail, err := h.buildPlaybookDetail(r.Context(), updated)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load playbook")
		return
	}
	h.publish(protocol.EventPlaybookUpdated, uuidToString(updated.WorkspaceID), "member", requestUserID(r), map[string]any{"playbook": detail})
	writeJSON(w, http.StatusOK, detail)
}

func (h *Handler) DeletePlaybook(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if _, err := h.Queries.DeletePlaybook(r.Context(), db.DeletePlaybookParams{
		ID:          playbook.ID,
		WorkspaceID: playbook.WorkspaceID,
	}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete playbook")
		return
	}
	h.publish(protocol.EventPlaybookDeleted, uuidToString(playbook.WorkspaceID), "member", requestUserID(r), map[string]any{
		"playbook_id": uuidToString(playbook.ID),
	})
	w.WriteHeader(http.StatusNoContent)
}

// ── Playbook Roles ──────────────────────────────────────────────────────────

func (h *Handler) AddPlaybookRole(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	role, err := h.Queries.CreatePlaybookRole(r.Context(), db.CreatePlaybookRoleParams{
		PlaybookID:  playbook.ID,
		Name:        req.Name,
		Description: req.Description,
	})
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "a role with this name already exists in this playbook")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to add role")
		return
	}
	h.publishPlaybookUpdated(r.Context(), r, playbook)
	writeJSON(w, http.StatusCreated, playbookRoleToResponse(role))
}

func (h *Handler) UpdatePlaybookRole(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	roleUUID, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "roleId"), "role id")
	if !ok {
		return
	}
	var req struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	params := db.UpdatePlaybookRoleParams{ID: roleUUID, PlaybookID: playbook.ID}
	if req.Name != nil {
		if *req.Name == "" {
			writeError(w, http.StatusBadRequest, "name cannot be empty")
			return
		}
		params.Name = pgtype.Text{String: *req.Name, Valid: true}
	}
	if req.Description != nil {
		params.Description = pgtype.Text{String: *req.Description, Valid: true}
	}
	role, err := h.Queries.UpdatePlaybookRole(r.Context(), params)
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "a role with this name already exists in this playbook")
			return
		}
		writeError(w, http.StatusNotFound, "role not found")
		return
	}
	h.publishPlaybookUpdated(r.Context(), r, playbook)
	writeJSON(w, http.StatusOK, playbookRoleToResponse(role))
}

func (h *Handler) DeletePlaybookRole(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	roleUUID, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "roleId"), "role id")
	if !ok {
		return
	}
	rows, err := h.Queries.DeletePlaybookRole(r.Context(), db.DeletePlaybookRoleParams{
		ID:         roleUUID,
		PlaybookID: playbook.ID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete role")
		return
	}
	if rows == 0 {
		writeError(w, http.StatusNotFound, "role not found")
		return
	}
	h.publishPlaybookUpdated(r.Context(), r, playbook)
	w.WriteHeader(http.StatusNoContent)
}

// ── Playbook Stages ─────────────────────────────────────────────────────────

// resolveStageRoleID parses an optional role id from the request and verifies
// it belongs to the playbook. An empty string clears the role (NULL).
func (h *Handler) resolveStageRoleID(w http.ResponseWriter, r *http.Request, playbookID pgtype.UUID, roleID string) (pgtype.UUID, bool) {
	if roleID == "" {
		return pgtype.UUID{}, true
	}
	roleUUID, ok := parseUUIDOrBadRequest(w, roleID, "role_id")
	if !ok {
		return pgtype.UUID{}, false
	}
	if _, err := h.Queries.GetPlaybookRole(r.Context(), db.GetPlaybookRoleParams{
		ID:         roleUUID,
		PlaybookID: playbookID,
	}); err != nil {
		writeError(w, http.StatusBadRequest, "role does not belong to this playbook")
		return pgtype.UUID{}, false
	}
	return roleUUID, true
}

func (h *Handler) AddPlaybookStage(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	var req struct {
		Name         string `json:"name"`
		Instructions string `json:"instructions"`
		ExitCriteria string `json:"exit_criteria"`
		RoleID       string `json:"role_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	roleID, ok := h.resolveStageRoleID(w, r, playbook.ID, req.RoleID)
	if !ok {
		return
	}
	maxPos, err := h.Queries.MaxPlaybookStagePosition(r.Context(), playbook.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to add stage")
		return
	}
	stage, err := h.Queries.CreatePlaybookStage(r.Context(), db.CreatePlaybookStageParams{
		PlaybookID:   playbook.ID,
		Position:     maxPos + 1,
		Name:         req.Name,
		Instructions: req.Instructions,
		ExitCriteria: req.ExitCriteria,
		RoleID:       roleID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to add stage")
		return
	}
	h.publishPlaybookUpdated(r.Context(), r, playbook)
	writeJSON(w, http.StatusCreated, playbookStageToResponse(stage))
}

func (h *Handler) UpdatePlaybookStage(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	stageUUID, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "stageId"), "stage id")
	if !ok {
		return
	}
	// Full-save semantics: the stage editor always submits the complete stage,
	// so every field (including role, which may be cleared) is written.
	var req struct {
		Name         string `json:"name"`
		Instructions string `json:"instructions"`
		ExitCriteria string `json:"exit_criteria"`
		RoleID       string `json:"role_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	roleID, ok := h.resolveStageRoleID(w, r, playbook.ID, req.RoleID)
	if !ok {
		return
	}
	stage, err := h.Queries.UpdatePlaybookStage(r.Context(), db.UpdatePlaybookStageParams{
		ID:           stageUUID,
		PlaybookID:   playbook.ID,
		Name:         pgtype.Text{String: req.Name, Valid: true},
		Instructions: pgtype.Text{String: req.Instructions, Valid: true},
		ExitCriteria: pgtype.Text{String: req.ExitCriteria, Valid: true},
		SetRole:      true,
		RoleID:       roleID,
	})
	if err != nil {
		writeError(w, http.StatusNotFound, "stage not found")
		return
	}
	h.publishPlaybookUpdated(r.Context(), r, playbook)
	writeJSON(w, http.StatusOK, playbookStageToResponse(stage))
}

func (h *Handler) DeletePlaybookStage(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	stageUUID, ok := parseUUIDOrBadRequest(w, chi.URLParam(r, "stageId"), "stage id")
	if !ok {
		return
	}
	rows, err := h.Queries.DeletePlaybookStage(r.Context(), db.DeletePlaybookStageParams{
		ID:         stageUUID,
		PlaybookID: playbook.ID,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete stage")
		return
	}
	if rows == 0 {
		writeError(w, http.StatusNotFound, "stage not found")
		return
	}
	// Re-sequence remaining stages to keep positions contiguous (1..N).
	if err := h.resequencePlaybookStages(r.Context(), playbook.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to resequence stages")
		return
	}
	h.publishPlaybookUpdated(r.Context(), r, playbook)
	w.WriteHeader(http.StatusNoContent)
}

// ReorderStages assigns positions 1..N to the playbook's stages in the order
// given by the request's stage_ids. The submitted set must exactly equal the
// playbook's current stage set.
func (h *Handler) ReorderStages(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	var req struct {
		StageIDs []string `json:"stage_ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	current, err := h.Queries.ListPlaybookStages(r.Context(), playbook.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load stages")
		return
	}
	if len(req.StageIDs) != len(current) {
		writeError(w, http.StatusBadRequest, "stage_ids must list every stage exactly once")
		return
	}
	currentSet := make(map[string]struct{}, len(current))
	for _, s := range current {
		currentSet[uuidToString(s.ID)] = struct{}{}
	}
	ordered := make([]pgtype.UUID, 0, len(req.StageIDs))
	seen := make(map[string]struct{}, len(req.StageIDs))
	for _, id := range req.StageIDs {
		if _, dup := seen[id]; dup {
			writeError(w, http.StatusBadRequest, "duplicate stage id in stage_ids")
			return
		}
		if _, exists := currentSet[id]; !exists {
			writeError(w, http.StatusBadRequest, "unknown stage id in stage_ids")
			return
		}
		seen[id] = struct{}{}
		su, parseOk := parseUUIDOrBadRequest(w, id, "stage id")
		if !parseOk {
			return
		}
		ordered = append(ordered, su)
	}

	tx, err := h.TxStarter.Begin(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reorder stages")
		return
	}
	defer tx.Rollback(r.Context())
	qtx := h.Queries.WithTx(tx)
	for i, su := range ordered {
		if err := qtx.SetPlaybookStagePosition(r.Context(), db.SetPlaybookStagePositionParams{
			ID:         su,
			PlaybookID: playbook.ID,
			Position:   int32(i + 1),
		}); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to reorder stages")
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reorder stages")
		return
	}

	detail, err := h.buildPlaybookDetail(r.Context(), playbook)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load playbook")
		return
	}
	h.publish(protocol.EventPlaybookUpdated, uuidToString(playbook.WorkspaceID), "member", requestUserID(r), map[string]any{"playbook": detail})
	writeJSON(w, http.StatusOK, detail)
}

// resequencePlaybookStages rewrites stage positions to a contiguous 1..N range
// in their current position order. Used after a delete so a removed ordinal
// does not leave a gap.
func (h *Handler) resequencePlaybookStages(ctx context.Context, playbookID pgtype.UUID) error {
	stages, err := h.Queries.ListPlaybookStages(ctx, playbookID)
	if err != nil {
		return err
	}
	tx, err := h.TxStarter.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	qtx := h.Queries.WithTx(tx)
	for i, s := range stages {
		want := int32(i + 1)
		if s.Position == want {
			continue
		}
		if err := qtx.SetPlaybookStagePosition(ctx, db.SetPlaybookStagePositionParams{
			ID:         s.ID,
			PlaybookID: playbookID,
			Position:   want,
		}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
