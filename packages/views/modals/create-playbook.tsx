"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@multica/core/api";
import { useWorkspaceId } from "@multica/core/hooks";
import { useWorkspacePaths } from "@multica/core/paths";
import { workspaceKeys } from "@multica/core/workspace/queries";
import { isImeComposing } from "@multica/core/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@multica/ui/components/ui/dialog";
import { Button } from "@multica/ui/components/ui/button";
import { Input } from "@multica/ui/components/ui/input";
import { Label } from "@multica/ui/components/ui/label";
import { Textarea } from "@multica/ui/components/ui/textarea";

import { useNavigation } from "../navigation";
import { useT } from "../i18n";

export function CreatePlaybookModal({ onClose }: { onClose: () => void }) {
  const { t } = useT("modals");
  const router = useNavigation();
  const wsPaths = useWorkspacePaths();
  const wsId = useWorkspaceId();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const canSubmit = !!name.trim() && !creating;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setCreating(true);
    try {
      const playbook = await api.createPlaybook({
        name: name.trim(),
        description: description.trim() || undefined,
      });
      queryClient.invalidateQueries({ queryKey: workspaceKeys.playbooks(wsId) });
      onClose();
      toast.success(t(($) => $.create_playbook.toast_created));
      router.push(wsPaths.playbookDetail(playbook.id));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t(($) => $.create_playbook.toast_failed),
      );
      setCreating(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(($) => $.create_playbook.title)}</DialogTitle>
          <DialogDescription>
            {t(($) => $.create_playbook.description)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label className="text-xs text-muted-foreground">
              {t(($) => $.create_playbook.name_label)}
            </Label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t(($) => $.create_playbook.name_placeholder)}
              className="mt-1"
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (e.key === "Enter") void handleSubmit();
              }}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">
              {t(($) => $.create_playbook.description_label)}
            </Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t(($) => $.create_playbook.description_placeholder)}
              className="mt-1"
              rows={3}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t(($) => $.create_playbook.cancel)}
          </Button>
          <Button onClick={() => void handleSubmit()} disabled={!canSubmit}>
            {creating
              ? t(($) => $.create_playbook.submitting)
              : t(($) => $.create_playbook.submit)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
