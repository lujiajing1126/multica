"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@multica/core/api";
import { useWorkspaceId } from "@multica/core/hooks";
import { workspaceKeys } from "@multica/core/workspace/queries";
import type { PlaybookRole, PlaybookStage } from "@multica/core/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@multica/ui/components/ui/dialog";
import { Button } from "@multica/ui/components/ui/button";
import { Input } from "@multica/ui/components/ui/input";
import { Label } from "@multica/ui/components/ui/label";
import { Textarea } from "@multica/ui/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@multica/ui/components/ui/native-select";

import { useT } from "../../i18n";

export function StageDialog({
  open,
  onOpenChange,
  playbookId,
  roles,
  stage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playbookId: string;
  roles: PlaybookRole[];
  // null = create a new stage
  stage: PlaybookStage | null;
}) {
  const { t } = useT("playbooks");
  const wsId = useWorkspaceId();
  const qc = useQueryClient();

  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [exitCriteria, setExitCriteria] = useState("");
  const [roleId, setRoleId] = useState("");
  const [saving, setSaving] = useState(false);

  // Reset the form whenever the dialog opens for a different stage.
  useEffect(() => {
    if (!open) return;
    setName(stage?.name ?? "");
    setInstructions(stage?.instructions ?? "");
    setExitCriteria(stage?.exit_criteria ?? "");
    setRoleId(stage?.role_id ?? "");
  }, [open, stage]);

  const canSubmit = !!name.trim() && !saving;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      if (stage) {
        await api.updatePlaybookStage(playbookId, stage.id, {
          name: name.trim(),
          instructions,
          exit_criteria: exitCriteria,
          role_id: roleId,
        });
      } else {
        await api.addPlaybookStage(playbookId, {
          name: name.trim(),
          instructions,
          exit_criteria: exitCriteria,
          role_id: roleId || undefined,
        });
      }
      qc.invalidateQueries({ queryKey: workspaceKeys.playbooks(wsId) });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {stage
              ? t(($) => $.stage_dialog.edit_title)
              : t(($) => $.stage_dialog.add_title)}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label className="text-xs text-muted-foreground">
              {t(($) => $.stage_dialog.name_label)}
            </Label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t(($) => $.stage_dialog.name_placeholder)}
              className="mt-1"
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">
              {t(($) => $.stage_dialog.instructions_label)}
            </Label>
            <Textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t(($) => $.stage_dialog.instructions_placeholder)}
              className="mt-1"
              rows={4}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">
              {t(($) => $.stage_dialog.exit_label)}
            </Label>
            <Textarea
              value={exitCriteria}
              onChange={(e) => setExitCriteria(e.target.value)}
              placeholder={t(($) => $.stage_dialog.exit_placeholder)}
              className="mt-1"
              rows={2}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">
              {t(($) => $.stage_dialog.role_label)}
            </Label>
            <NativeSelect
              className="mt-1 w-full"
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
            >
              <NativeSelectOption value="">
                {t(($) => $.stage_dialog.role_none)}
              </NativeSelectOption>
              {roles.map((role) => (
                <NativeSelectOption key={role.id} value={role.id}>
                  {role.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t(($) => $.stage_dialog.cancel)}
          </Button>
          <Button onClick={() => void handleSubmit()} disabled={!canSubmit}>
            {saving
              ? t(($) => $.stage_dialog.saving)
              : t(($) => $.stage_dialog.save)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
