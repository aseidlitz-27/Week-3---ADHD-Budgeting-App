"use client";

import CoachConversation from "@/components/chat/CoachConversation";

/** Full-screen chat body for the dedicated /chat page. */
export default function ChatClient({ userEmail }: { userEmail?: string }) {
  return <CoachConversation userEmail={userEmail} maxWidth="sm" />;
}
