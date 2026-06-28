// A Playbook is a workspace-level, reusable definition of an ordered sequence
// of stages describing how a squad should execute a class of work. Any squad
// can apply a playbook; roles are declared on the playbook and resolved against
// the applying squad's members at runtime by the squad leader.

export interface Playbook {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  creator_id: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  stage_count: number;
  role_count: number;
}

export interface PlaybookRole {
  id: string;
  playbook_id: string;
  name: string;
  description: string;
  created_at: string;
}

export interface PlaybookStage {
  id: string;
  playbook_id: string;
  position: number;
  name: string;
  instructions: string;
  exit_criteria: string;
  // The declared role this stage is delegated to (null = no specific role).
  role_id: string | null;
  // Resolved role name, present on detail/list payloads for display.
  role_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlaybookDetail extends Playbook {
  roles: PlaybookRole[];
  stages: PlaybookStage[];
}

export interface CreatePlaybookRequest {
  name: string;
  description?: string;
}

export interface UpdatePlaybookRequest {
  name?: string;
  description?: string;
}

export interface CreatePlaybookRoleRequest {
  name: string;
  description?: string;
}

export interface UpdatePlaybookRoleRequest {
  name?: string;
  description?: string;
}

export interface CreatePlaybookStageRequest {
  name: string;
  instructions?: string;
  exit_criteria?: string;
  /** Declared role id; empty string clears the role. */
  role_id?: string;
}

export interface UpdatePlaybookStageRequest {
  name: string;
  instructions: string;
  exit_criteria: string;
  /** Declared role id; empty string clears the role. */
  role_id: string;
}

export interface ReorderStagesRequest {
  stage_ids: string[];
}

export interface ApplyPlaybookRequest {
  parent_issue_id: string;
  squad_id: string;
}

export interface ApplyPlaybookResponse {
  issues: unknown[];
  missing_roles: string[];
}

export interface RoleCoverageResponse {
  required_roles: string[];
  missing_roles: string[];
}
