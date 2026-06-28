package handler

import (
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

func TestBuildStageIssueDescription(t *testing.T) {
	t.Run("instructions only", func(t *testing.T) {
		got := buildStageIssueDescription(db.ListPlaybookStagesRow{
			Instructions: "Do the work",
		})
		if got != "Do the work" {
			t.Fatalf("got %q", got)
		}
	})

	t.Run("appends exit criteria section", func(t *testing.T) {
		got := buildStageIssueDescription(db.ListPlaybookStagesRow{
			Instructions: "Do the work",
			ExitCriteria: "Tests pass",
		})
		if !strings.Contains(got, "## Exit / acceptance criteria\nTests pass") {
			t.Fatalf("missing exit criteria section: %q", got)
		}
	})

	t.Run("appends role delegation block naming the role", func(t *testing.T) {
		got := buildStageIssueDescription(db.ListPlaybookStagesRow{
			Instructions: "Do the work",
			RoleName:     pgtype.Text{String: "Reviewer", Valid: true},
		})
		if !strings.Contains(got, "## Stage delegation") {
			t.Fatalf("missing delegation block: %q", got)
		}
		if !strings.Contains(got, "Accepted role: Reviewer") {
			t.Fatalf("delegation block does not name the role: %q", got)
		}
		if !strings.Contains(got, "choose a suitable agent within the squad") {
			t.Fatalf("delegation block missing fallback guidance: %q", got)
		}
	})

	t.Run("no role means no delegation block", func(t *testing.T) {
		got := buildStageIssueDescription(db.ListPlaybookStagesRow{
			Instructions: "Do the work",
		})
		if strings.Contains(got, "Stage delegation") {
			t.Fatalf("unexpected delegation block: %q", got)
		}
	})

	t.Run("role-only stage does not lead with blank lines", func(t *testing.T) {
		got := buildStageIssueDescription(db.ListPlaybookStagesRow{
			RoleName: pgtype.Text{String: "Reviewer", Valid: true},
		})
		if strings.HasPrefix(got, "\n") {
			t.Fatalf("description should not start with a newline: %q", got)
		}
		if !strings.HasPrefix(got, "## Stage delegation") {
			t.Fatalf("expected delegation block at start: %q", got)
		}
	})
}
