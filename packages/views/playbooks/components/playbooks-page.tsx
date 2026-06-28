"use client";

import { BookText, Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { playbookListOptions } from "@multica/core/workspace/queries";
import { useModalStore } from "@multica/core/modals";
import { Button } from "@multica/ui/components/ui/button";
import {
  ListGrid,
  ListGridCell,
  ListGridHeader,
  ListGridHeaderCell,
  ListGridRow,
  LIST_GRID_BOTTOM_CLEARANCE,
} from "@multica/ui/components/ui/list-grid";
import { Skeleton } from "@multica/ui/components/ui/skeleton";

import { useRowLink } from "../../navigation";
import { PageHeader } from "../../layout/page-header";
import { useT } from "../../i18n";

const GRID_COLS =
  "grid-cols-[0.75rem_minmax(160px,1fr)_6rem_6rem_8rem_0.75rem]";

export function PlaybooksPage() {
  const { t } = useT("playbooks");
  const workspace = useCurrentWorkspace();
  const wsId = workspace?.id ?? "";
  const p = useWorkspacePaths();
  const rowLink = useRowLink();

  const { data: playbooks = [], isLoading } = useQuery({
    ...playbookListOptions(wsId),
    enabled: !!wsId,
  });

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      <PageHeader className="justify-between px-5">
        <div className="flex items-center gap-2">
          <BookText className="h-4 w-4 text-muted-foreground" />
          <h1 className="text-sm font-medium">{t(($) => $.page.title)}</h1>
          {playbooks.length > 0 && (
            <span className="font-mono text-xs tabular-nums text-muted-foreground/70">
              {playbooks.length}
            </span>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-8 w-8 gap-1 px-0 md:w-auto md:px-2.5"
          aria-label={t(($) => $.page.new_button)}
          onClick={() => useModalStore.getState().open("create-playbook")}
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{t(($) => $.page.new_button)}</span>
        </Button>
      </PageHeader>

      {isLoading ? (
        <LoadingSkeleton />
      ) : playbooks.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
          <BookText className="size-10 text-muted-foreground/50" />
          <p className="text-sm font-medium">{t(($) => $.page.empty_title)}</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            {t(($) => $.page.empty_hint)}
          </p>
          <Button
            size="sm"
            onClick={() => useModalStore.getState().open("create-playbook")}
          >
            <Plus className="size-3.5" />
            {t(($) => $.page.new_button)}
          </Button>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto @container">
          <ListGrid
            className={GRID_COLS}
            style={{ paddingBottom: LIST_GRID_BOTTOM_CLEARANCE }}
          >
            <ListGridHeader>
              <ListGridHeaderCell>{t(($) => $.page.table.name)}</ListGridHeaderCell>
              <ListGridHeaderCell>{t(($) => $.page.table.stages)}</ListGridHeaderCell>
              <ListGridHeaderCell>{t(($) => $.page.table.roles)}</ListGridHeaderCell>
              <ListGridHeaderCell>{t(($) => $.page.table.created)}</ListGridHeaderCell>
              <span aria-hidden="true" />
            </ListGridHeader>
            {playbooks.map((pb) => (
              <ListGridRow
                key={pb.id}
                className="cursor-pointer"
                {...rowLink(p.playbookDetail(pb.id))}
              >
                <ListGridCell className="gap-3">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <BookText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="block min-w-0 truncate text-sm font-medium">
                      {pb.name}
                    </span>
                    {pb.description ? (
                      <span className="block min-w-0 truncate text-xs text-muted-foreground">
                        {pb.description}
                      </span>
                    ) : null}
                  </div>
                </ListGridCell>
                <ListGridCell className="text-xs tabular-nums text-muted-foreground">
                  {pb.stage_count}
                </ListGridCell>
                <ListGridCell className="text-xs tabular-nums text-muted-foreground">
                  {pb.role_count}
                </ListGridCell>
                <ListGridCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                  {new Date(pb.created_at).toLocaleDateString()}
                </ListGridCell>
                <span aria-hidden="true" />
              </ListGridRow>
            ))}
          </ListGrid>
        </div>
      )}
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="min-h-0 flex-1 overflow-auto @container">
      <ListGrid className={GRID_COLS}>
        <ListGridHeader>
          <ListGridHeaderCell><Skeleton className="h-3 w-12" /></ListGridHeaderCell>
          <ListGridHeaderCell><Skeleton className="h-3 w-12" /></ListGridHeaderCell>
          <ListGridHeaderCell><Skeleton className="h-3 w-12" /></ListGridHeaderCell>
          <ListGridHeaderCell><Skeleton className="h-3 w-12" /></ListGridHeaderCell>
          <span aria-hidden="true" />
        </ListGridHeader>
        {Array.from({ length: 4 }).map((_, i) => (
          <ListGridRow key={i} className="h-16 hover:bg-transparent">
            <ListGridCell className="gap-3">
              <Skeleton className="size-8 rounded-md" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-32 max-w-full" />
                <Skeleton className="h-3 w-48 max-w-full" />
              </div>
            </ListGridCell>
            <ListGridCell><Skeleton className="h-3 w-6" /></ListGridCell>
            <ListGridCell><Skeleton className="h-3 w-6" /></ListGridCell>
            <ListGridCell><Skeleton className="h-3 w-16" /></ListGridCell>
            <span aria-hidden="true" />
          </ListGridRow>
        ))}
      </ListGrid>
    </div>
  );
}
