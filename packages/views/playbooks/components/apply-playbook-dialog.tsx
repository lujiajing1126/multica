"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";
import { api } from "@multica/core/api";
import { useWorkspaceId } from "@multica/core/hooks";
import {
  squadListOptions,
  playbookRoleCoverageOptions,
} from "@multica/core/workspace/queries";
import type { SearchIssueResult } from "@multica/core/types";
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
import {
  NativeSelect,
  NativeSelectOption,
} from "@multica/ui/components/ui/native-select";

import { useT } from "../../i18n";

export function ApplyPlaybookDialog({
  open,
  onOpenChange,
  playbookId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playbookId: string;
}) {
  const { t } = useT("playbooks");
  const wsId = useWorkspaceId();

  const { data: squads = [] } = useQuery({
    ...squadListOptions(wsId),
    enabled: open && !!wsId,
  });

  const [squadId, setSquadId] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<SearchIssueResult | null>(null);
  const [applying, setApplying] = useState(false);

  const { data: searchResults } = useQuery({
    queryKey: ["playbook-apply-issue-search", wsId, search],
    queryFn: () => api.searchIssues({ q: search.trim(), limit: 8 }),
    enabled: open && search.trim().length > 0,
  });

  const { data: coverage } = useQuery({
    ...playbookRoleCoverageOptions(wsId, playbookId, squadId),
    enabled: open && !!wsId && !!squadId,
  });

  const missingRoles = coverage?.missing_roles ?? [];
  const issues = useMemo(() => searchResults?.issues ?? [], [searchResults]);
  const canApply = !!squadId && !!selected && !applying;

  const handleApply = async () => {
    if (!canApply || !selected) return;
    setApplying(true);
    try {
      await api.applyPlaybook(playbookId, {
        parent_issue_id: selected.id,
        squad_id: squadId,
      });
      toast.success(t(($) => $.apply_dialog.success));
      onOpenChange(false);
      setSelected(null);
      setSearch("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(($) => $.apply_dialog.title)}</DialogTitle>
          <DialogDescription>
            {t(($) => $.apply_dialog.description)}
          </DialogDescription>
        </DialogHeader>

        {squads.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {t(($) => $.apply_dialog.no_squads)}
          </p>
        ) : (
          <div className="space-y-4">
            <div>
              <Label className="text-xs text-muted-foreground">
                {t(($) => $.apply_dialog.squad_label)}
              </Label>
              <NativeSelect
                className="mt-1 w-full"
                value={squadId}
                onChange={(e) => setSquadId(e.target.value)}
              >
                <NativeSelectOption value="">
                  {t(($) => $.apply_dialog.squad_placeholder)}
                </NativeSelectOption>
                {squads.map((s) => (
                  <NativeSelectOption key={s.id} value={s.id}>
                    {s.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            {missingRoles.length > 0 && (
              <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                {t(($) => $.apply_dialog.missing_roles, {
                  roles: missingRoles.join(", "),
                })}
              </p>
            )}

            <div>
              <Label className="text-xs text-muted-foreground">
                {t(($) => $.apply_dialog.issue_label)}
              </Label>
              {selected ? (
                <button
                  type="button"
                  className="mt-1 flex w-full items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-left text-sm"
                  onClick={() => setSelected(null)}
                >
                  <Check className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate">{selected.title}</span>
                </button>
              ) : (
                <>
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t(($) => $.apply_dialog.issue_placeholder)}
                    className="mt-1"
                  />
                  {issues.length > 0 && (
                    <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border">
                      {issues.map((issue) => (
                        <button
                          key={issue.id}
                          type="button"
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                          onClick={() => setSelected(issue)}
                        >
                          <span className="truncate">{issue.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t(($) => $.apply_dialog.cancel)}
          </Button>
          <Button onClick={() => void handleApply()} disabled={!canApply}>
            {applying ? (
              <>
                <Loader2 className="mr-1 size-3.5 animate-spin" />
                {t(($) => $.apply_dialog.applying)}
              </>
            ) : (
              t(($) => $.apply_dialog.apply)
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
