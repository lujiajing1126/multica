-- Playbook: a workspace-scoped, reusable definition of an ordered sequence of
-- stages describing how a squad should execute a class of work. Any squad can
-- apply a playbook; there is no stored squad<->playbook binding. Roles are
-- declared on the playbook and resolved against the applying squad's members at
-- runtime by the squad leader (no apply-time member binding).
CREATE TABLE playbook (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    creator_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    archived_at TIMESTAMPTZ,
    UNIQUE(workspace_id, name)
);

CREATE INDEX idx_playbook_workspace ON playbook(workspace_id);

-- Declared roles required by a playbook (e.g. "Reviewer", "Implementer").
-- Stages reference a role; at apply time the squad leader delegates each stage
-- to a squad member holding the matching role (matched case-insensitively
-- against squad_member.role), falling back to a suitable agent.
CREATE TABLE playbook_role (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    playbook_id UUID NOT NULL REFERENCES playbook(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(playbook_id, name)
);

CREATE INDEX idx_playbook_role_playbook ON playbook_role(playbook_id);

-- Ordered stages of a playbook. `position` is a 1-based contiguous INTEGER
-- ordinal (re-sequenced on reorder). At apply time `position` maps directly to
-- issue.stage, so the stored order IS the runtime barrier order. `role_id` is
-- nullable: a stage may have no required role, and deleting a role leaves its
-- stages role-less rather than breaking them.
CREATE TABLE playbook_stage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    playbook_id UUID NOT NULL REFERENCES playbook(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 1),
    name TEXT NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    exit_criteria TEXT NOT NULL DEFAULT '',
    role_id UUID REFERENCES playbook_role(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_playbook_stage_playbook ON playbook_stage(playbook_id, position);
