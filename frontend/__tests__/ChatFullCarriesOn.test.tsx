import { act } from "@testing-library/react";
import { useChatbotStore } from "@/stores/chatbot";
import { chatbotApi } from "@/lib/api";

/**
 * A chat that fills up hands over to a new one that carries on (2026-12-09).
 *
 * Before this the store dropped the closed conversation's id without a word:
 * the next message opened a brand-new conversation that knew nothing, and a
 * manager halfway through placing a week's staff had to explain it all
 * again. Now the id is kept as `continueFrom`, the next start sends it, and a
 * "Start new chat" button is shown -- keyed on the server's `fallbackReason`,
 * never on the reply's wording.
 */

jest.mock("@/lib/api", () => ({
  chatbotApi: {
    startConversation: jest.fn(),
    sendMessage: jest.fn(),
    commands: jest.fn(),
    available: jest.fn(),
  },
}));

const api = chatbotApi as jest.Mocked<typeof chatbotApi>;

beforeEach(() => {
  jest.clearAllMocks();
  useChatbotStore.setState({
    conversationId: "full_1",
    messages: [],
    sending: false,
    error: null,
    continueFrom: null,
    limit: null,
    conversationPct: null,
  });
  (api.startConversation as jest.Mock).mockResolvedValue({ id: "next_1" });
});

async function send(text: string) {
  await act(async () => {
    await useChatbotStore.getState().send(text);
  });
}

describe("when the server says the chat is full", () => {
  beforeEach(async () => {
    (api.sendMessage as jest.Mock).mockResolvedValueOnce({
      reply: 'This chat is full. Tap "Start new chat" and I will carry on where we left off.',
      status: "FALLBACK_TRIGGERED",
      route: "none",
      fallbackReason: "conversation-cap-exhausted",
    });
    await send("put anna on tuesday");
  });

  it("keeps the closed chat to carry on from, and shows the button", () => {
    const state = useChatbotStore.getState();
    expect(state.conversationId).toBeNull();
    expect(state.continueFrom).toBe("full_1");
    expect(state.limit).toBe("full");
  });

  it("starts the next conversation FROM the full one, once", async () => {
    act(() => useChatbotStore.getState().continueInNewChat());
    expect(useChatbotStore.getState().messages).toEqual([]);
    expect(useChatbotStore.getState().limit).toBeNull();

    (api.sendMessage as jest.Mock).mockResolvedValue({ reply: "Sure.", status: "IN_PROGRESS", route: "L1" });
    await send("and wednesday?");
    expect(api.startConversation).toHaveBeenCalledWith("full_1");
    expect(useChatbotStore.getState().continueFrom).toBeNull();
  });

  it("carries on even if they just type again instead of tapping", async () => {
    (api.sendMessage as jest.Mock).mockResolvedValue({ reply: "Sure.", status: "IN_PROGRESS", route: "L1" });
    await send("and wednesday?");
    expect(api.startConversation).toHaveBeenCalledWith("full_1");
  });

  it("does NOT carry on after a deliberate New chat", async () => {
    act(() => useChatbotStore.getState().newChat());
    (api.sendMessage as jest.Mock).mockResolvedValue({ reply: "Hi.", status: "IN_PROGRESS", route: "L1" });
    await send("hello");
    expect(api.startConversation).toHaveBeenCalledWith(undefined);
  });
});

it("offers no new chat for a daily limit, which a new chat would hit too", async () => {
  (api.sendMessage as jest.Mock).mockResolvedValueOnce({
    reply: "You have used all of today's assistant time.",
    status: "FALLBACK_TRIGGERED",
    route: "none",
    fallbackReason: "daily-user-cap-exhausted",
  });
  await send("hello");
  expect(useChatbotStore.getState().limit).toBe("spent");
});

it("remembers how full the chat is, for the getting-long note", async () => {
  (api.sendMessage as jest.Mock).mockResolvedValueOnce({
    reply: "Sure.",
    status: "IN_PROGRESS",
    route: "L1",
    usage: { conversationPct: 83 },
  });
  await send("hello");
  expect(useChatbotStore.getState().conversationPct).toBe(83);
});
