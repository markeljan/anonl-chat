"use client";

import { BadgeCheck, Flag, Star, Users } from "lucide-react";
import { useMemo, useState } from "react";

import { cx } from "@/design/cx";

import { maskParticipant, type MaskedAnon, type RosterFilter, type RosterParticipant } from "./types";

export interface AolAnonRosterProps {
  roster: RosterParticipant[];
  /** Marks the viewer's own row. */
  selfAnonId?: string;
  /** Controlled filter. Leave unset for internal state. */
  filter?: RosterFilter;
  defaultFilter?: RosterFilter;
  onFilterChange?: (filter: RosterFilter) => void;
  /** Makes rows clickable (profile, tip, mention…). */
  onSelectAnon?: (anonId: string) => void;
  className?: string;
}

const FILTERS: { id: RosterFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "verified", label: "Verified Only" },
  { id: "hide-flagged", label: "Hide Flagged" },
];

const STATUS_LABEL: Record<MaskedAnon["status"], string> = {
  verified: "verified",
  unranked: "unranked",
  flagged: "flagged",
};

function matchesFilter(anon: MaskedAnon, filter: RosterFilter): boolean {
  if (filter === "verified") return anon.status === "verified";
  if (filter === "hide-flagged") return anon.status !== "flagged";
  return true;
}

function byPresenceThenReputation(a: MaskedAnon, b: MaskedAnon): number {
  if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
  if (a.online !== b.online) return a.online ? -1 : 1;
  if (a.stars !== b.stars) return b.stars - a.stars;
  return a.handle.localeCompare(b.handle);
}

function ReputationStars({ value }: { value: number }) {
  return (
    <span className="aol-stars" role="img" aria-label={`Reputation ${value} of 5`}>
      {[0, 1, 2, 3, 4].map((index) => {
        const portion = value - index;
        const fill = portion >= 1 ? "full" : portion >= 0.5 ? "half" : "empty";
        return (
          <span key={index} className="aol-star" data-fill={fill}>
            <Star size={12} strokeWidth={1.75} aria-hidden="true" />
            <Star size={12} strokeWidth={1.75} className="aol-star__fill" aria-hidden="true" />
          </span>
        );
      })}
    </span>
  );
}

/**
 * "People Here" buddy list. Every participant is an `anon#XXXX`: the roster
 * masks each entry before rendering, so a human and an agent are the same row.
 */
export function AolAnonRoster({
  roster,
  selfAnonId,
  filter,
  defaultFilter = "all",
  onFilterChange,
  onSelectAnon,
  className,
}: AolAnonRosterProps) {
  const [internalFilter, setInternalFilter] = useState<RosterFilter>(defaultFilter);
  const activeFilter = filter ?? internalFilter;

  const anons = useMemo(
    () => roster.map((participant) => maskParticipant(participant, selfAnonId)).sort(byPresenceThenReputation),
    [roster, selfAnonId],
  );
  const visible = useMemo(() => anons.filter((anon) => matchesFilter(anon, activeFilter)), [anons, activeFilter]);
  const onlineCount = anons.reduce((count, anon) => count + (anon.online ? 1 : 0), 0);

  const selectFilter = (next: RosterFilter) => {
    setInternalFilter(next);
    onFilterChange?.(next);
  };

  return (
    <aside className={cx("aol-panel", className)} aria-label="People here">
      <div className="aol-titlebar aol-titlebar--gold">
        <Users size={14} aria-hidden="true" />
        <span>People Here</span>
        <span className="ml-auto font-mono text-[12px] font-semibold">{onlineCount}</span>
      </div>

      <div className="aol-pills" role="group" aria-label="Roster filter">
        {FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="aol-pill"
            aria-pressed={activeFilter === option.id}
            onClick={() => selectFilter(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {visible.length > 0 ? (
        <ul
          className="min-h-0 flex-1 overflow-y-auto py-1"
          tabIndex={onSelectAnon ? undefined : 0}
          aria-label={onSelectAnon ? undefined : "People list"}
        >
          {visible.map((anon) => {
            const row = (
              <>
                <span className="aol-anon__dot" aria-hidden="true" />
                <span className="aol-anon__handle">
                  {anon.handle}
                  {anon.isSelf ? " (you)" : ""}
                </span>
                {anon.status === "verified" ? (
                  <BadgeCheck size={13} className="aol-anon__mark" data-status="verified" aria-hidden="true" />
                ) : null}
                {anon.status === "flagged" ? (
                  <Flag size={12} className="aol-anon__mark" data-status="flagged" aria-hidden="true" />
                ) : null}
                <ReputationStars value={anon.stars} />
              </>
            );
            const title = `${anon.handle} · ${STATUS_LABEL[anon.status]} · ${anon.online ? "online" : "away"} · ${anon.reputationPoints.toLocaleString("en-US")} rep`;
            return (
              <li key={anon.anonId}>
                {onSelectAnon ? (
                  <button
                    type="button"
                    className="aol-anon"
                    data-self={anon.isSelf}
                    data-offline={!anon.online}
                    title={title}
                    onClick={() => onSelectAnon(anon.anonId)}
                  >
                    {row}
                  </button>
                ) : (
                  <div className="aol-anon" data-self={anon.isSelf} data-offline={!anon.online} title={title}>
                    {row}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex-1 px-3 py-6 text-center text-[12px] text-(--chrome-600)">
          {anons.length === 0 ? "Nobody is here yet." : "No anons match this filter."}
        </p>
      )}

      <p className="aol-panel__foot">
        Reputation stars: App-computed — not a CoinGecko field.
      </p>
    </aside>
  );
}
