import { render, screen, fireEvent } from "@testing-library/react";
import { readFileSync } from "fs";
import path from "path";

/**
 * Orla must say it is an AI wherever it appears (2026-12-08).
 *
 * App Review returned the first Manager and Worker submissions under 2.1
 * asking which AI services the apps use, after an earlier 2.3.1 rejection
 * over the assistant's name. The EU AI Act's transparency duty (Art. 50,
 * applicable 2026-08-02) also expects a person to be told they are talking
 * to an AI. Before this, nothing on screen said so -- "Orla" reads like a
 * colleague. These tests exist so a header tidy-up cannot quietly drop it.
 *
 * Only the frontend catalogues are checked here: locales.test.ts in each
 * mobile app already asserts those catalogues deep-equal these, so a
 * missing or English-only translation fails there too.
 */

const mockProbe = jest.fn();
jest.mock("@/lib/api", () => ({
  chatbotApi: {
    probeCommands: () => mockProbe(),
    commands: jest.fn().mockResolvedValue([]),
    startConversation: jest.fn(),
    sendMessage: jest.fn(),
  },
}));

jest.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k }),
}));

import { ChatWidget } from "@/components/chatbot/ChatWidget";
import { useChatbotStore } from "@/stores/chatbot";

const LOCALES = ["en", "de", "fr", "uk", "ur", "ar"] as const;

describe("Orla is labelled as an AI", () => {
  beforeEach(() => {
    useChatbotStore.setState({
      available: null,
      open: false,
      conversationId: null,
      commands: [],
      messages: [],
      sending: false,
      error: null,
    });
    mockProbe.mockResolvedValue([]);
  });

  it("shows the AI notice in the open chat panel", async () => {
    render(<ChatWidget />);
    fireEvent.click(await screen.findByRole("button", { name: "Orla" }));
    expect(await screen.findByText("AI assistant · can make mistakes")).toBeInTheDocument();
  });

  it.each(LOCALES)("%s defines a translated chatbot.aiNotice", (locale) => {
    const file = path.join(__dirname, "..", "lib", "i18n", "locales", `${locale}.json`);
    const catalogue = JSON.parse(readFileSync(file, "utf8"));
    const notice: unknown = catalogue.chatbot?.aiNotice;
    expect(typeof notice).toBe("string");
    expect((notice as string).trim().length).toBeGreaterThan(0);
    // An English string in another catalogue is a missing translation, not a
    // translation -- the shape test above would pass it.
    if (locale !== "en") {
      expect(notice).not.toBe("AI assistant · can make mistakes");
    }
  });
});
