import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * Answers to tap under a reply (2026-12-09).
 *
 * In the 2026-12-08 incident every "I couldn't find X -- did you mean Y?"
 * made the admin retype the whole request. The server now sends the close
 * names (or the person's own hotels) as `suggestions`; tapping one sends it as
 * an ordinary message. Two things it must never do: sit beside a
 * confirmation, where a tap could be mistaken for approval, or linger under
 * an older reply once the conversation has moved on.
 */

const mockSendMessage = jest.fn();

jest.mock("@/lib/api", () => ({
  chatbotApi: {
    isAvailable: jest.fn().mockResolvedValue(true),
    commands: jest.fn().mockResolvedValue([]),
    startConversation: jest.fn().mockResolvedValue({ id: "conv_1", status: "IN_PROGRESS" }),
    sendMessage: (...args: unknown[]) => mockSendMessage(...args),
  },
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k }),
}));

import { ChatPanel } from "@/components/chatbot/ChatPanel";
import { useChatbotStore } from "@/stores/chatbot";
import type { ChatMessage } from "@/lib/types";

function seed(messages: ChatMessage[]) {
  useChatbotStore.setState({
    available: true,
    open: true,
    conversationId: "conv_1",
    commands: [],
    sending: false,
    error: null,
    view: "chat",
    limit: null,
    conversationPct: null,
    messages,
  });
}

const ASKED: ChatMessage[] = [
  { id: "m1", role: "user", text: "put tahirulah on monday" },
  {
    id: "m2",
    role: "assistant",
    text: 'I couldn\'t find "tahirulah" on the team. Did you mean Tahir Ullah?',
    suggestions: ["Tahir Ullah"],
  },
];

beforeEach(() => {
  jest.clearAllMocks();
});

it("shows the close name as a button, and a tap sends it as a message", async () => {
  seed(ASKED);
  mockSendMessage.mockResolvedValue({ reply: "Place Tahir Ullah on Monday?", status: "IN_PROGRESS", route: "L1" });

  render(<ChatPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Tahir Ullah" }));

  await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith("conv_1", { text: "Tahir Ullah" }));
});

it("does not show options under an older reply", () => {
  seed([...ASKED, { id: "m3", role: "user", text: "never mind" }]);
  render(<ChatPanel />);
  expect(screen.queryByRole("button", { name: "Tahir Ullah" })).toBeNull();
});

it("never shows options beside a confirmation", () => {
  seed([
    { id: "m1", role: "user", text: "put anna on monday" },
    {
      id: "m2",
      role: "assistant",
      text: "Place Anna on Monday?",
      pendingConfirmation: { token: "t", summary: "Place Anna on Monday?", toolName: "assignments.place_worker" },
      suggestions: ["Anna Braun"],
    },
  ]);
  render(<ChatPanel />);
  expect(screen.queryByRole("button", { name: "Anna Braun" })).toBeNull();
});

it("keeps the options the server sent on the reply", async () => {
  seed([]);
  mockSendMessage.mockResolvedValue({
    reply: "Which hotel do you mean -- Hotel Adler or Hotel Krone?",
    status: "IN_PROGRESS",
    route: "L1",
    suggestions: ["Hotel Adler", "Hotel Krone"],
  });
  await useChatbotStore.getState().send("put anna on monday");
  const last = useChatbotStore.getState().messages.at(-1)!;
  expect(last.suggestions).toEqual(["Hotel Adler", "Hotel Krone"]);
});

/**
 * The third choice beside Yes and No (2026-12-11): an automatic pick of free
 * staff offers "open a job request" as well. Server-built `alternatives` --
 * unlike `suggestions`, these DO sit beside a confirmation, and a tap is an
 * ordinary message, never an approval.
 */
const PICKED: ChatMessage[] = [
  { id: "m1", role: "user", text: "put 3 cleaners at east on wednesday" },
  {
    id: "m2",
    role: "assistant",
    text: "Pick free staff and put them on the schedule: ...",
    pendingConfirmation: {
      token: "t",
      summary: "Pick free staff and put them on the schedule: ...",
      toolName: "assignments.fill_with_free_staff",
      alternatives: ["Open a job request for 3 cleaners on 2026-12-17"],
    },
    suggestions: ["Anna Braun"],
  },
];

it("shows the server's alternative beside the Yes/No, and a tap sends it as a plain message", async () => {
  seed(PICKED);
  mockSendMessage.mockResolvedValue({ reply: "What times is the shift?", status: "IN_PROGRESS", route: "L1" });
  render(<ChatPanel />);

  // Ordinary suggestions are still never shown beside a confirmation.
  expect(screen.queryByRole("button", { name: "Anna Braun" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Open a job request for 3 cleaners on 2026-12-17" }));
  await waitFor(() =>
    expect(mockSendMessage).toHaveBeenCalledWith("conv_1", { text: "Open a job request for 3 cleaners on 2026-12-17" })
  );
  // Text only: no confirm token goes with it.
  expect(JSON.stringify(mockSendMessage.mock.calls[0])).not.toMatch(/confirm/);
});

it("hides the alternative once the confirmation is answered", () => {
  seed([{ ...PICKED[0] }, { ...PICKED[1], resolved: "cancelled" }]);
  render(<ChatPanel />);
  expect(screen.queryByRole("button", { name: /Open a job request/ })).toBeNull();
});
