"use client";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { housekeepingApi } from "@/lib/api";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { buildRoomPrompt } from "@/lib/room-prompt";
import { useAuthStore } from "@/stores/auth";
import { useChatbotStore } from "@/stores/chatbot";

/**
 * Opens Orla with the room reminder on a manager's first visit of the Berlin
 * day, when a hotel of theirs has nothing saved for today (owner, 2026-12-13,
 * "open Orla once a day").
 *
 * Manager and regional manager -- both, or RM silently misses it (CLAUDE.md).
 * Not admin: the server returns no hotels for an admin anyway.
 *
 * Once a day per user and browser: the key is written as soon as the check
 * has run, so closing the panel, or saving the rooms elsewhere, never brings
 * it back that day. A failed check is silent and is retried on the next
 * page load -- a reminder is not worth an error on screen.
 */
export function useDailyRoomPrompt(available: boolean | null) {
  const { t } = useTranslation();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const role = useAuthStore((s) => s.user?.role ?? null);
  const greet = useChatbotStore((s) => s.greet);
  const setOpen = useChatbotStore((s) => s.setOpen);

  useEffect(() => {
    if (available !== true || !userId || (role !== "manager" && role !== "regional_manager")) return;
    const key = `orla-room-prompt:${userId}:${todayKeyInCalendarTimezone()}`;
    try {
      if (window.localStorage.getItem(key)) return;
    } catch {
      return; // storage blocked: never risk opening it on every page
    }
    let alive = true;
    housekeepingApi
      .todayPrompt()
      .then((r) => {
        if (!alive) return;
        window.localStorage.setItem(key, "1");
        if (r.hotels.length === 0) return;
        const { text, suggestions } = buildRoomPrompt(t, r.hotels);
        greet(text, suggestions);
        setOpen(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [available, userId, role, t, greet, setOpen]);
}
