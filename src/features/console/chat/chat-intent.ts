import { createContext } from 'react';

export const questionLimit = 4000;

export type ChatIntent = { caseId: string; question: string } | null;

// Navigation between console pages must not put the user's words into a URL.
export const ChatIntentContext = createContext<{
  intent: ChatIntent;
  setIntent: (intent: ChatIntent) => void;
} | null>(null);
