import { render, screen } from "@testing-library/react";
import { ChatWidget } from "@/components/chatbot/ChatWidget";
import { useChatbotStore } from "@/stores/chatbot";

/**
 * WSTAFF-11, 2026-12-20 audit: in Arabic (RTL) the floating Orla launcher was
 * anchored with `right-4`, which put it over the sidebar's settings and language
 * controls on the right-hand (start) side. It must be anchored to the END side
 * with a logical class, so it lands opposite the sidebar in both directions.
 * Tailwind's `end-*` compiles to `inset-inline-end`, which flips with `dir`.
 */
jest.mock("@/lib/api", () => ({
  chatbotApi: {
    probeCommands: jest.fn().mockResolvedValue([]),
    commands: jest.fn().mockResolvedValue([]),
    startConversation: jest.fn(),
    sendMessage: jest.fn(),
  },
}));
jest.mock("@/hooks/useDailyRoomPrompt", () => ({ useDailyRoomPrompt: () => null }));
jest.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k }),
}));

beforeEach(() => {
  useChatbotStore.setState({ available: true, open: false, conversationId: null, commands: [], messages: [], sending: false, error: null });
});

it("anchors the launcher to the end side with logical classes, not physical ones", async () => {
  render(<ChatWidget />);
  const launcher = await screen.findByRole("button", { name: "Orla" });
  expect(launcher).toHaveClass("end-4");
  expect(launcher).toHaveClass("sm:end-6");
  expect(launcher).not.toHaveClass("right-4");
  expect(launcher).not.toHaveClass("left-4");
  expect(launcher).not.toHaveClass("sm:right-6");
});
