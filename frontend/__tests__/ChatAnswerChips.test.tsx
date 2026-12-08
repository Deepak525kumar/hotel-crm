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
