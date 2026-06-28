package handler

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/multica-ai/multica/server/internal/service"
)

// decodeInto runs a handler and decodes its JSON response body into v, failing
// the test on a non-2xx status.
func decodeInto(t *testing.T, rec *httptest.ResponseRecorder, v any) {
	t.Helper()
	if rec.Code < 200 || rec.Code >= 300 {
		t.Fatalf("unexpected status %d: %s", rec.Code, rec.Body.String())
	}
	if v != nil {
		if err := json.NewDecoder(rec.Body).Decode(v); err != nil {
			t.Fatalf("decode response: %v", err)
		}
	}
}

// TestApplyPlaybookCreatesStagedChildren exercises the full apply flow against a
// real database: a playbook with a declared role and two stages, applied to a
// parent issue assigned to a squad, produces one staged child per stage,
// assigned to the squad, with stage-1 active and stage-2 parked.
func TestApplyPlaybookCreatesStagedChildren(t *testing.T) {
	if testPool == nil {
		t.Skip("no database")
	}
	ctx := context.Background()

	// Leader = the fixture agent.
	var leaderAgentID string
	if err := testPool.QueryRow(ctx, `SELECT id FROM agent WHERE workspace_id = $1 LIMIT 1`, testWorkspaceID).Scan(&leaderAgentID); err != nil {
		t.Fatalf("load fixture agent: %v", err)
	}

	// Squad with the leader + a "Reviewer" member (the human test user).
	var squadID string
	if err := testPool.QueryRow(ctx, `
		INSERT INTO squad (workspace_id, name, leader_id, creator_id)
		VALUES ($1, 'Playbook Test Squad', $2, $3) RETURNING id
	`, testWorkspaceID, leaderAgentID, testUserID).Scan(&squadID); err != nil {
		t.Fatalf("create squad: %v", err)
	}
	if _, err := testPool.Exec(ctx, `
		INSERT INTO squad_member (squad_id, member_type, member_id, role)
		VALUES ($1, 'agent', $2, 'leader'), ($1, 'member', $3, 'Reviewer')
	`, squadID, leaderAgentID, testUserID); err != nil {
		t.Fatalf("add squad members: %v", err)
	}

	// Parent issue assigned to the squad (backlog so the parent itself does not
	// enqueue the leader; the apply flow's stage-1 child still will).
	parentRes, err := testHandler.IssueService.Create(ctx, service.IssueCreateParams{
		WorkspaceID:  parseUUID(testWorkspaceID),
		Title:        "Playbook Parent",
		Status:       "backlog",
		Priority:     "none",
		AssigneeType: pgtype.Text{String: "squad", Valid: true},
		AssigneeID:   parseUUID(squadID),
		CreatorType:  "member",
		CreatorID:    parseUUID(testUserID),
	}, service.IssueCreateOpts{})
	if err != nil {
		t.Fatalf("create parent issue: %v", err)
	}
	parentID := uuidToString(parentRes.Issue.ID)

	// Playbook + "Reviewer" role + two stages (stage 1 references the role).
	var pb PlaybookDetailResponse
	rec := httptest.NewRecorder()
	testHandler.CreatePlaybook(rec, newRequest("POST", "/api/playbooks", map[string]any{"name": "PR Review"}))
	decodeInto(t, rec, &pb)
	playbookID := pb.ID

	t.Cleanup(func() {
		c := context.Background()
		testPool.Exec(c, `DELETE FROM issue WHERE parent_issue_id = $1`, parentID)
		testPool.Exec(c, `DELETE FROM issue WHERE id = $1`, parentID)
		testPool.Exec(c, `DELETE FROM playbook WHERE id = $1`, playbookID)
		testPool.Exec(c, `DELETE FROM squad WHERE id = $1`, squadID)
	})

	var role PlaybookRoleResponse
	rec = httptest.NewRecorder()
	testHandler.AddPlaybookRole(rec, withURLParam(newRequest("POST", "/api/playbooks/"+playbookID+"/roles", map[string]any{"name": "Reviewer"}), "id", playbookID))
	decodeInto(t, rec, &role)

	addStage := func(name, roleID string) {
		rec := httptest.NewRecorder()
		body := map[string]any{"name": name}
		if roleID != "" {
			body["role_id"] = roleID
		}
		testHandler.AddPlaybookStage(rec, withURLParam(newRequest("POST", "/api/playbooks/"+playbookID+"/stages", body), "id", playbookID))
		decodeInto(t, rec, nil)
	}
	addStage("Review", role.ID)
	addStage("Merge", "")

	// Apply.
	var applyResp ApplyPlaybookResponse
	rec = httptest.NewRecorder()
	testHandler.ApplyPlaybook(rec, withURLParam(newRequest("POST", "/api/playbooks/"+playbookID+"/apply", map[string]any{
		"parent_issue_id": parentID,
		"squad_id":        squadID,
	}), "id", playbookID))
	decodeInto(t, rec, &applyResp)

	if len(applyResp.Issues) != 2 {
		t.Fatalf("expected 2 staged children, got %d", len(applyResp.Issues))
	}
	if len(applyResp.MissingRoles) != 0 {
		t.Fatalf("expected no missing roles (squad has a Reviewer), got %v", applyResp.MissingRoles)
	}

	// Inspect the created children in stage order.
	type childRow struct {
		stage      int32
		status     string
		assigneeT  string
		assigneeID string
		originType string
		descr      string
	}
	rows, err := testPool.Query(ctx, `
		SELECT stage, status, assignee_type, assignee_id, origin_type, description
		FROM issue WHERE parent_issue_id = $1 ORDER BY stage
	`, parentID)
	if err != nil {
		t.Fatalf("query children: %v", err)
	}
	defer rows.Close()
	var children []childRow
	for rows.Next() {
		var c childRow
		var assigneeT, assigneeID, originType pgtype.Text
		var assigneeUUID pgtype.UUID
		if err := rows.Scan(&c.stage, &c.status, &assigneeT, &assigneeUUID, &originType, &c.descr); err != nil {
			t.Fatalf("scan child: %v", err)
		}
		c.assigneeT = assigneeT.String
		c.assigneeID = uuidToString(assigneeUUID)
		c.originType = originType.String
		_ = assigneeID
		children = append(children, c)
	}
	if len(children) != 2 {
		t.Fatalf("expected 2 child rows, got %d", len(children))
	}

	c1, c2 := children[0], children[1]
	if c1.stage != 1 || c2.stage != 2 {
		t.Fatalf("stages not 1,2: got %d,%d", c1.stage, c2.stage)
	}
	if c1.status != "todo" {
		t.Errorf("stage 1 should be todo, got %q", c1.status)
	}
	if c2.status != "backlog" {
		t.Errorf("stage 2 should be backlog, got %q", c2.status)
	}
	for _, c := range children {
		if c.assigneeT != "squad" || c.assigneeID != squadID {
			t.Errorf("child stage %d should be assigned to the squad, got %s/%s", c.stage, c.assigneeT, c.assigneeID)
		}
		if c.originType != "playbook" {
			t.Errorf("child stage %d origin_type should be playbook, got %q", c.stage, c.originType)
		}
	}
	if !strings.Contains(c1.descr, "Accepted role: Reviewer") {
		t.Errorf("stage 1 description missing role delegation block: %q", c1.descr)
	}
}

// TestPlaybookRoleCoverageReportsMissingRoles verifies the advisory coverage
// check: a stage role with no matching squad member is reported as missing.
func TestPlaybookRoleCoverageReportsMissingRoles(t *testing.T) {
	if testPool == nil {
		t.Skip("no database")
	}
	ctx := context.Background()

	var leaderAgentID string
	if err := testPool.QueryRow(ctx, `SELECT id FROM agent WHERE workspace_id = $1 LIMIT 1`, testWorkspaceID).Scan(&leaderAgentID); err != nil {
		t.Fatalf("load fixture agent: %v", err)
	}
	var squadID string
	if err := testPool.QueryRow(ctx, `
		INSERT INTO squad (workspace_id, name, leader_id, creator_id)
		VALUES ($1, 'Coverage Test Squad', $2, $3) RETURNING id
	`, testWorkspaceID, leaderAgentID, testUserID).Scan(&squadID); err != nil {
		t.Fatalf("create squad: %v", err)
	}
	// Only a leader, no "Deployer".
	if _, err := testPool.Exec(ctx, `
		INSERT INTO squad_member (squad_id, member_type, member_id, role)
		VALUES ($1, 'agent', $2, 'leader')
	`, squadID, leaderAgentID); err != nil {
		t.Fatalf("add member: %v", err)
	}

	var pb PlaybookDetailResponse
	rec := httptest.NewRecorder()
	testHandler.CreatePlaybook(rec, newRequest("POST", "/api/playbooks", map[string]any{"name": "Deploy Flow"}))
	decodeInto(t, rec, &pb)
	playbookID := pb.ID

	t.Cleanup(func() {
		c := context.Background()
		testPool.Exec(c, `DELETE FROM playbook WHERE id = $1`, playbookID)
		testPool.Exec(c, `DELETE FROM squad WHERE id = $1`, squadID)
	})

	var role PlaybookRoleResponse
	rec = httptest.NewRecorder()
	testHandler.AddPlaybookRole(rec, withURLParam(newRequest("POST", "/api/playbooks/"+playbookID+"/roles", map[string]any{"name": "Deployer"}), "id", playbookID))
	decodeInto(t, rec, &role)

	rec = httptest.NewRecorder()
	testHandler.AddPlaybookStage(rec, withURLParam(newRequest("POST", "/api/playbooks/"+playbookID+"/stages", map[string]any{"name": "Deploy", "role_id": role.ID}), "id", playbookID))
	decodeInto(t, rec, nil)

	var coverage RoleCoverageResponse
	rec = httptest.NewRecorder()
	testHandler.GetRoleCoverage(rec, withURLParam(newRequest("GET", "/api/playbooks/"+playbookID+"/role-coverage?squad_id="+squadID, nil), "id", playbookID))
	decodeInto(t, rec, &coverage)

	if len(coverage.RequiredRoles) != 1 || coverage.RequiredRoles[0] != "Deployer" {
		t.Fatalf("expected required roles [Deployer], got %v", coverage.RequiredRoles)
	}
	if len(coverage.MissingRoles) != 1 || coverage.MissingRoles[0] != "Deployer" {
		t.Fatalf("expected missing roles [Deployer], got %v", coverage.MissingRoles)
	}
}
