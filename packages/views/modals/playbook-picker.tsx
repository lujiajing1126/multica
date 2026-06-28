"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookText, Check, TriangleAlert } from "lucide-react";
import {
  playbookListOptions,
  playbookRoleCoverageOptions,
} from "@multica/core/workspace/queries";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@multica/ui/components/ui/popover";
import { PillButton } from "../common/pill-button";
import {
  PickerEmpty,
  PickerItem,
} from "../issues/components/pickers/property-picker";
import { matchesPinyin } from "../editor/extensions/pinyin-match";
import { useT } from "../i18n";

// Squad-gated playbook picker for the create-issue modal. Lists every workspace
// playbook; selecting one expands it into staged children (delegated to the
// chosen squad) on create. Surfaces a non-blocking role-coverage warning.
export function PlaybookPicker({
  wsId,
  squadId,
  value,
  onChange,
}: {
  wsId: string;
  squadId: string;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
}) {
  const { t } = useT("playbooks");
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");

  const { data: playbooks = [] } = useQuery({
    ...playbookListOptions(wsId),
    enabled: open && !!wsId,
  });

  const { data: coverage } = useQuery({
    ...playbookRoleCoverageOptions(wsId, value ?? "", squadId),
    enabled: !!wsId && !!value && !!squadId,
  });
  const missingRoles = coverage?.missing_roles ?? [];

  const selected = useMemo(
    () => playbooks.find((p) => p.id === value),
    [playbooks, value],
  );

  const q = filter.trim().toLowerCase();
  const filtered = playbooks.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || matchesPinyin(p.name, q),
  );

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setFilter("");
      }}
    >
      <PopoverTrigger
        render={
          <PillButton>
            <BookText className="size-3.5 text-muted-foreground" />
            <span className="truncate">
              {selected?.name ?? t(($) => $.picker.label)}
            </span>
            {value && missingRoles.length > 0 && (
              <TriangleAlert className="size-3 text-amber-500" />
            )}
          </PillButton>
        }
      />
      <PopoverContent align="start" className="w-64 p-0">
        <div className="border-b px-2 py-1.5">
          <input
            autoFocus
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t(($) => $.picker.search_placeholder)}
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          <PickerItem
            selected={!value}
            onClick={() => {
              onChange(undefined);
              setOpen(false);
              setFilter("");
            }}
          >
            <span className="text-muted-foreground">{t(($) => $.picker.none)}</span>
          </PickerItem>
          {filtered.map((pb) => (
            <PickerItem
              key={pb.id}
              selected={value === pb.id}
              onClick={() => {
                onChange(pb.id);
                setOpen(false);
                setFilter("");
              }}
            >
              <BookText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{pb.name}</span>
              {value === pb.id && <Check className="ml-auto size-3.5 text-primary" />}
            </PickerItem>
          ))}
          {filtered.length === 0 && <PickerEmpty />}
        </div>
        {value && missingRoles.length > 0 && (
          <div className="border-t px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
            {t(($) => $.picker.missing_roles, { roles: missingRoles.join(", ") })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
