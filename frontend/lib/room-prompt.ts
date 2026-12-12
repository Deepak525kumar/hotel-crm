/**
 * The once-a-day room reminder Orla opens with (owner, 2026-12-13: "when
 * manager logs in everyday he should be prompted to update the status of rooms
 * in the chatbot").
 *
 * Built on the client from GET /housekeeping/today-prompt, which lists the
 * caller's hotels with a room list and nothing saved for today. It is a local
 * message, never sent to the model: the buttons under it are ordinary text,
 * so a tap goes through Orla's normal path -- housekeeping.copy_occupancy or
 * set_occupancy -- with its own confirmation. Nothing is saved by the prompt.
 *
 * The manager app builds the same message (mobile/manager-app/src/lib/room-prompt.ts);
 * keep the two in step.
 */
export interface PromptHotel { id: string; name: string; yesterday_set: boolean }
type Translate = (key: string, vars?: Record<string, unknown>) => string;

const MAX_NAMED = 3;
const MAX_BUTTONS = 4;

export function buildRoomPrompt(t: Translate, hotels: PromptHotel[]): { text: string; suggestions: string[] } {
  const names = hotels.slice(0, MAX_NAMED).map((h) => h.name).join(", ");
  const list = hotels.length > MAX_NAMED ? t("housekeeping.prompt.more", { names, count: hotels.length - MAX_NAMED }) : names;
  const suggestions: string[] = [];
  for (const h of hotels) {
    // "Same as yesterday" only where yesterday has something to copy; the
    // tool would refuse otherwise, and a button that only refuses is noise.
    if (h.yesterday_set) suggestions.push(t("housekeeping.prompt.copy", { hotel: h.name }));
    suggestions.push(t("housekeeping.prompt.set", { hotel: h.name }));
    if (suggestions.length >= MAX_BUTTONS) break;
  }
  return { text: t("housekeeping.prompt.body", { hotels: list }), suggestions: suggestions.slice(0, MAX_BUTTONS) };
}
