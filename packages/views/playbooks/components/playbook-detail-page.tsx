"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  BookText,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@multica/core/api";
import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { useWorkspaceId } from "@multica/core/hooks";
import { isImeComposing } from "@multica/core/utils";
import { playbookDetailOptions, workspaceKeys } from "@multica/core/workspace/queries";
import type { PlaybookStage } from "@multica/core/types";
import { Button } from "@multica/ui/components/ui/button";
import { Input } from "@multica/ui/components/ui/input";
import { Textarea } from "@multica/ui/components/ui/textarea";
import { Badge } from "@multica/ui/components/ui/badge";
import { Skeleton } from "@multica/ui/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@multica/ui/components/ui/alert-dialog";

import { AppLink, useNavigation } from "../../navigation";
import { PageHeader } from "../../layout/page-header";
import { useT } from "../../i18n";
import { StageDialog } from "./stage-editor";
import { ApplyPlaybookDialog } from "./apply-playbook-dialog";

export function PlaybookDetailPage() {
  const { t } = useT("playbooks");
  const workspace = useCurrentWorkspace();
  const wsId = useWorkspaceId();
  const p = useWorkspacePaths();
  const { pathname, push } = useNavigation();
  const qc = useQueryClient();
  const playbookId = pathname.split("/").pop() ?? "";

  const { data: playbook, isLoading } = useQuery({
    ...playbookDetailOptions(wsId, playbookId),
    enabled: !!workspace?.id && !!playbookId,
  });

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: workspaceKeys.playbooks(wsId) });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [newRole, setNewRole] = useState("");
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [editingStage, setEditingStage] = useState<PlaybookStage | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    if (playbook) {
      setName(playbook.name);
      setDescription(playbook.description);
    }
  }, [playbook?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !playbook) {
    return (
      <div className="flex flex-1 min-h-0 flex-col">
        <PageHeader className="px-5">
          <Skeleton className="h-4 w-40" />
        </PageHeader>
        <div className="space-y-4 p-5">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-20 w-full max-w-xl" />
        </div>
      </div>
    );
  }

  const roles = playbook.roles;
  const stages = playbook.stages;

  const savePlaybook = async (patch: { name?: string; description?: string }) => {
    try {
      await api.updatePlaybook(playbookId, patch);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const addRole = async () => {
    const value = newRole.trim();
    if (!value) return;
    try {
      await api.addPlaybookRole(playbookId, { name: value });
      setNewRole("");
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteRole = async (roleId: string) => {
    try {
      await api.deletePlaybookRole(playbookId, roleId);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const moveStage = async (index: number, dir: -1 | 1) => {
    const next = index + dir;
    if (next < 0 || next >= stages.length) return;
    const ids = stages.map((s) => s.id);
    const a = ids[index]!;
    ids[index] = ids[next]!;
    ids[next] = a;
    try {
      await api.reorderPlaybookStages(playbookId, ids);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteStage = async (stageId: string) => {
    try {
      await api.deletePlaybookStage(playbookId, stageId);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const deletePlaybook = async () => {
    try {
      await api.deletePlaybook(playbookId);
      invalidate();
      toast.success(t(($) => $.delete_dialog.success));
      push(p.playbooks());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      <PageHeader className="justify-between px-5">
        <div className="flex min-w-0 items-center gap-2">
          <AppLink href={p.playbooks()} className="text-muted-foreground hover:text-foreground">
            <BookText className="h-4 w-4" />
          </AppLink>
          <h1 className="truncate text-sm font-medium">{playbook.name}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setApplyOpen(true)}>
            <Play className="size-3.5" />
            <span className="hidden md:inline">{t(($) => $.detail.apply_button)}</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground hover:text-destructive"
            aria-label={t(($) => $.page.delete_action)}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </PageHeader>

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-2xl space-y-8 p-5">
          {/* Identity */}
          <div className="space-y-3">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name !== playbook.name && savePlaybook({ name: name.trim() })}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              placeholder={t(($) => $.detail.name_placeholder)}
              className="text-base font-medium"
            />
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => description !== playbook.description && savePlaybook({ description })}
              placeholder={t(($) => $.detail.description_placeholder)}
              rows={2}
            />
          </div>

          {/* Roles */}
          <section className="space-y-2">
            <div>
              <h2 className="text-sm font-medium">{t(($) => $.detail.roles.title)}</h2>
              <p className="text-xs text-muted-foreground">{t(($) => $.detail.roles.hint)}</p>
            </div>
            {roles.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {roles.map((role) => (
                  <Badge key={role.id} variant="secondary" className="gap-1 pr-1">
                    {role.name}
                    <button
                      type="button"
                      aria-label={t(($) => $.detail.roles.delete_aria, { name: role.name })}
                      className="rounded-full text-muted-foreground hover:text-foreground"
                      onClick={() => void deleteRole(role.id)}
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground/70">{t(($) => $.detail.roles.empty)}</p>
            )}
            <div className="flex items-center gap-2">
              <Input
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                onKeyDown={(e) => {
                  if (isImeComposing(e)) return;
                  if (e.key === "Enter") void addRole();
                }}
                placeholder={t(($) => $.detail.roles.add_placeholder)}
                className="h-8 max-w-xs"
              />
              <Button size="sm" variant="outline" disabled={!newRole.trim()} onClick={() => void addRole()}>
                <Plus className="size-3.5" />
                {t(($) => $.detail.roles.add)}
              </Button>
            </div>
          </section>

          {/* Stages */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-medium">{t(($) => $.detail.stages.title)}</h2>
                <p className="text-xs text-muted-foreground">{t(($) => $.detail.stages.hint)}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingStage(null);
                  setStageDialogOpen(true);
                }}
              >
                <Plus className="size-3.5" />
                {t(($) => $.detail.stages.add)}
              </Button>
            </div>
            {stages.length === 0 ? (
              <p className="rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
                {t(($) => $.detail.stages.empty)}
              </p>
            ) : (
              <div className="space-y-2">
                {stages.map((stage, index) => (
                  <div
                    key={stage.id}
                    className="group/stage flex items-start gap-3 rounded-lg border px-3 py-2.5"
                  >
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{stage.name}</span>
                        {stage.role_name ? (
                          <Badge variant="outline" className="shrink-0 text-[10px]">
                            {stage.role_name}
                          </Badge>
                        ) : (
                          <span className="shrink-0 text-[10px] text-muted-foreground/60">
                            {t(($) => $.detail.stages.no_role)}
                          </span>
                        )}
                      </div>
                      {stage.instructions ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {stage.instructions}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/stage:opacity-100">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={index === 0}
                        aria-label={t(($) => $.detail.stages.move_up)}
                        onClick={() => void moveStage(index, -1)}
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={index === stages.length - 1}
                        aria-label={t(($) => $.detail.stages.move_down)}
                        onClick={() => void moveStage(index, 1)}
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={t(($) => $.detail.stages.edit)}
                        onClick={() => {
                          setEditingStage(stage);
                          setStageDialogOpen(true);
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={t(($) => $.detail.stages.delete)}
                        onClick={() => void deleteStage(stage.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <StageDialog
        open={stageDialogOpen}
        onOpenChange={setStageDialogOpen}
        playbookId={playbookId}
        roles={roles}
        stage={editingStage}
      />
      <ApplyPlaybookDialog open={applyOpen} onOpenChange={setApplyOpen} playbookId={playbookId} />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(($) => $.delete_dialog.title)}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(($) => $.delete_dialog.description, { name: playbook.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t(($) => $.delete_dialog.cancel)}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void deletePlaybook()}>
              {t(($) => $.delete_dialog.confirm)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
