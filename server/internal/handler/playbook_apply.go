package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/multica-ai/multica/server/internal/service"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
	"github.com/multica-ai/multica/server/pkg/protocol"
)

// ── Response types ──────────────────────────────────────────────────────────

type ApplyPlaybookResponse struct {
	Issues       []IssueResponse `json:"issues"`
	MissingRoles []string        `json:"missing_roles"`
}

type RoleCoverageResponse struct {
	RequiredRoles []string `json:"required_roles"`
	MissingRoles  []string `json:"missing_roles"`
}

// ── Role coverage ───────────────────────────────────────────────────────────

// computeRoleCoverage returns the distinct roles referenced by the playbook's
// stages (in first-appearance order) and the subset of those not covered by any
// member of the squad. Matching is case-insensitive and trimmed against the
// free-text squad_member.role label. Coverage is advisory only — the leader
// resolves gaps at runtime — so a miss never blocks.
func (h *Handler) computeRoleCoverage(ctx context.Context, squad db.Squad, stages []db.ListPlaybookStagesRow) (required []string, missing []string) {
	seen := make(map[string]bool)
	for _, s := range stages {
		if !s.RoleName.Valid {
			continue
		}
		name := strings.TrimSpace(s.RoleName.String)
		if name == "" {
			continue
		}
		key := strings.ToLower(name)
		if !seen[key] {
			seen[key] = true
			required = append(required, name)
		}
	}
	if len(required) == 0 {
		return required, nil
	}

	members, err := h.Queries.ListSquadMembers(ctx, squad.ID)
	if err != nil {
		members = nil
	}
	have := make(map[string]bool, len(members))
	for _, m := range members {
		role := strings.ToLower(strings.TrimSpace(m.Role))
		if role != "" {
			have[role] = true
		}
	}
	for _, name := range required {
		if !have[strings.ToLower(name)] {
			missing = append(missing, name)
		}
	}
	return required, missing
}

// buildStageIssueDescription composes the child issue body for a playbook
// stage: the stage instructions, then (when set) an exit-criteria section, then
// (when the stage has a role) a delegation note instructing the squad leader
// which role to hand the work to.
func buildStageIssueDescription(stage db.ListPlaybookStagesRow) string {
	var sb strings.Builder
	sb.WriteString(stage.Instructions)
	if c := strings.TrimSpace(stage.ExitCriteria); c != "" {
		if sb.Len() > 0 {
			sb.WriteString("\n\n")
		}
		sb.WriteString("## Exit / acceptance criteria\n")
		sb.WriteString(c)
	}
	if stage.RoleName.Valid {
		if role := strings.TrimSpace(stage.RoleName.String); role != "" {
			if sb.Len() > 0 {
				sb.WriteString("\n\n")
			}
			sb.WriteString("## Stage delegation\nAccepted role: ")
			sb.WriteString(role)
			sb.WriteString(". Delegate this stage to a squad member whose role is \"")
			sb.WriteString(role)
			sb.WriteString("\". If no member holds that role, choose a suitable agent within the squad.")
		}
	}
	return sb.String()
}

// applyPlaybookStages expands a playbook into one staged child issue per stage
// under the given parent, assigned to the squad so its leader delegates by
// role. Stage 1 is created `todo` (active); later stages are parked `backlog`
// so the issue.stage barrier advances them in order. Each create runs in its
// own transaction; a per-stage failure is returned but earlier children remain.
func (h *Handler) applyPlaybookStages(ctx context.Context, playbook db.Playbook, parent db.Issue, squad db.Squad, creatorType, creatorID string) ([]IssueResponse, []string, error) {
	stages, err := h.Queries.ListPlaybookStages(ctx, playbook.ID)
	if err != nil {
		return nil, nil, err
	}
	_, missing := h.computeRoleCoverage(ctx, squad, stages)

	prefix := h.getIssuePrefix(ctx, parent.WorkspaceID)
	creatorUUID := parseUUID(creatorID)
	created := make([]IssueResponse, 0, len(stages))

	for i, stage := range stages {
		status := "backlog"
		if i == 0 {
			status = "todo"
		}
		ordinal := int32(i + 1)

		res, err := h.IssueService.Create(ctx, service.IssueCreateParams{
			WorkspaceID:   parent.WorkspaceID,
			Title:         stage.Name,
			Description:   pgtype.Text{String: buildStageIssueDescription(stage), Valid: true},
			Status:        status,
			Priority:      "none",
			AssigneeType:  pgtype.Text{String: "squad", Valid: true},
			AssigneeID:    squad.ID,
			CreatorType:   creatorType,
			CreatorID:     creatorUUID,
			ParentIssueID: parent.ID,
			Stage:         pgtype.Int4{Int32: ordinal, Valid: true},
			OriginType:    pgtype.Text{String: "playbook", Valid: true},
			OriginID:      playbook.ID,
			// Stage names can legitimately repeat across playbooks/issues, and
			// these are system-generated; skip the duplicate guard.
			AllowDuplicate: true,
		}, service.IssueCreateOpts{
			ActorID: creatorID,
			BroadcastPayload: func(issue db.Issue, _ []db.Attachment) map[string]any {
				return map[string]any{"issue": issueToResponse(issue, prefix)}
			},
		})
		if err != nil {
			return created, missing, err
		}
		created = append(created, issueToResponse(res.Issue, prefix))
	}
	return created, missing, nil
}

// ── Endpoints ───────────────────────────────────────────────────────────────

// ApplyPlaybook expands a playbook into staged child issues under an existing
// parent issue, delegated to the given squad.
func (h *Handler) ApplyPlaybook(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}

	var req struct {
		ParentIssueID string `json:"parent_issue_id"`
		SquadID       string `json:"squad_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	parentUUID, ok := parseUUIDOrBadRequest(w, req.ParentIssueID, "parent_issue_id")
	if !ok {
		return
	}
	squadUUID, ok := parseUUIDOrBadRequest(w, req.SquadID, "squad_id")
	if !ok {
		return
	}

	parent, err := h.Queries.GetIssueInWorkspace(r.Context(), db.GetIssueInWorkspaceParams{
		ID:          parentUUID,
		WorkspaceID: playbook.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusNotFound, "parent issue not found")
		return
	}
	squad, err := h.Queries.GetSquadInWorkspace(r.Context(), db.GetSquadInWorkspaceParams{
		ID:          squadUUID,
		WorkspaceID: playbook.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusNotFound, "squad not found")
		return
	}

	workspaceID := uuidToString(playbook.WorkspaceID)
	userID := requestUserID(r)
	creatorType, creatorID := h.resolveActor(r, userID, workspaceID)

	issues, missing, err := h.applyPlaybookStages(r.Context(), playbook, parent, squad, creatorType, creatorID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to apply playbook: "+err.Error())
		return
	}

	h.publish(protocol.EventPlaybookUpdated, workspaceID, "member", userID, map[string]any{
		"playbook_id": uuidToString(playbook.ID),
		"applied_to":  uuidToString(parent.ID),
	})
	writeJSON(w, http.StatusCreated, ApplyPlaybookResponse{Issues: issues, MissingRoles: missing})
}

// GetRoleCoverage reports which of a playbook's required roles a squad does and
// does not cover, so the create-issue modal can warn before applying.
func (h *Handler) GetRoleCoverage(w http.ResponseWriter, r *http.Request) {
	playbook, ok := h.loadPlaybookForUser(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	squadUUID, ok := parseUUIDOrBadRequest(w, r.URL.Query().Get("squad_id"), "squad_id")
	if !ok {
		return
	}
	squad, err := h.Queries.GetSquadInWorkspace(r.Context(), db.GetSquadInWorkspaceParams{
		ID:          squadUUID,
		WorkspaceID: playbook.WorkspaceID,
	})
	if err != nil {
		writeError(w, http.StatusNotFound, "squad not found")
		return
	}
	stages, err := h.Queries.ListPlaybookStages(r.Context(), playbook.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load playbook stages")
		return
	}
	required, missing := h.computeRoleCoverage(r.Context(), squad, stages)
	if required == nil {
		required = []string{}
	}
	if missing == nil {
		missing = []string{}
	}
	writeJSON(w, http.StatusOK, RoleCoverageResponse{RequiredRoles: required, MissingRoles: missing})
}
