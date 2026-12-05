"use client";

import type { LucideIcon } from "lucide-react";
import { Bot, CircleDollarSign, Gift, MessagesSquare, Rocket, ShieldCheck, SquareTerminal } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";

import { cx } from "@/design/cx";
import { UI_MODES, UI_MODE_META, type UiMode } from "@/design/modes";

import { BrandMark } from "./BrandMark";
import { PRODUCT_NAME, TAGLINE } from "./copy";

export interface TopModeToggleProps {
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
  /** Quick actions. An action without a handler renders disabled. */
  onOpenOnboard?: () => void;
  onOpenReferral?: () => void;
  onOpenLaunchpad?: () => void;
  onOpenVault?: () => void;
  onOpenPayModal?: () => void;
  /** Wallet / identity controls, pinned to the right of the top row. */
  walletBarSlot?: ReactNode;
  className?: string;
}

const MODE_ICONS: Record<UiMode, LucideIcon> = {
  aol: MessagesSquare,
  board: SquareTerminal,
};

const subscribeToHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

interface QuickAction {
  id: string;
  label: string;
  /** Visible below the `lg` breakpoint; `label` stays the accessible name. */
  shortLabel: string;
  /** Short highlighted suffix, e.g. the referral share. */
  tag?: string;
  icon: LucideIcon;
  onSelect?: () => void;
}

/**
 * App top bar: brand, the AOL ⇄ Board mode switch, the wallet slot, and a
 * second row of quick actions. Skin follows the nearest `data-mode`.
 */
export function TopModeToggle({
  mode,
  onModeChange,
  onOpenOnboard,
  onOpenReferral,
  onOpenLaunchpad,
  onOpenVault,
  onOpenPayModal,
  walletBarSlot,
  className,
}: TopModeToggleProps) {
  const interactive = useSyncExternalStore(subscribeToHydration, clientReady, serverReady);
  const actions: QuickAction[] = [
    { id: "onboard", label: "Onboard Agent", shortLabel: "Onboard", icon: Bot, onSelect: onOpenOnboard },
    { id: "referral", label: "Referrals", shortLabel: "Referrals", tag: "25%", icon: Gift, onSelect: onOpenReferral },
    { id: "launchpad", label: "$ANONL Launchpad", shortLabel: "Launchpad", icon: Rocket, onSelect: onOpenLaunchpad },
    { id: "vault", label: "Shielded Vault", shortLabel: "Vault", icon: ShieldCheck, onSelect: onOpenVault },
    { id: "pay", label: "Universal Pay", shortLabel: "Pay", icon: CircleDollarSign, onSelect: onOpenPayModal },
  ];

  return (
    <header className={cx("topbar", className)}>
      <div className="topbar__main">
        <div className="brand">
          <BrandMark size={26} title={PRODUCT_NAME} />
          <span className="brand__word" aria-hidden="true">
            <b>A</b>n<b>O</b>n<b>L</b>
            <span className="brand__tld">.fun</span>
          </span>
        </div>

        <div className="mode-switch order-3 w-full md:order-none md:w-auto" role="group" aria-label="Interface mode">
          {UI_MODES.map((option) => {
            const meta = UI_MODE_META[option];
            const Icon = MODE_ICONS[option];
            return (
              <button
                key={option}
                type="button"
                className="mode-switch__btn"
                aria-pressed={mode === option}
                title={meta.description}
                onClick={() => onModeChange(option)}
              >
                <Icon size={15} aria-hidden="true" />
                <span className="lg:hidden">{meta.shortLabel}</span>
                <span className="hidden lg:inline">{meta.label}</span>
              </button>
            );
          })}
        </div>

        {walletBarSlot ? <div className="ml-auto flex min-w-0 items-center gap-2">{walletBarSlot}</div> : null}
      </div>

      <nav className="topbar__actions" aria-label="Quick actions">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className="quick-action"
            aria-haspopup="dialog"
            aria-label={action.tag ? undefined : action.label}
            disabled={!interactive || !action.onSelect}
            onClick={action.onSelect}
          >
            <action.icon size={15} aria-hidden="true" />
            <span className="quick-action__label">
              <span className="lg:hidden" aria-hidden={action.tag ? undefined : true}>
                {action.shortLabel}
              </span>
              <span className="hidden lg:inline">{action.label}</span>
            </span>
            {action.tag ? <span className="quick-action__tag">{action.tag}</span> : null}
          </button>
        ))}
        <span className="topbar__tagline hidden lg:inline">{TAGLINE}</span>
      </nav>
    </header>
  );
}
