"use client";

import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Chip from "@mui/material/Chip";
import Alert from "@mui/material/Alert";
import CircularProgress from "@mui/material/CircularProgress";

export type Source = { title: string; source: string };
export type Msg = {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  usedPersonalData?: boolean;
};

const STORAGE_KEY = "adhd-budget-coach-conversation";

const STARTERS = [
  "What's safe for me to spend right now?",
  "Where did my money go in the last 30 days?",
  "What bills are coming up?",
  "Why are bills so hard to keep track of with ADHD?",
  "Help me make a plan to stop overspending.",
];

const GREETING: Msg = {
  role: "assistant",
  content:
    "Hi — I'm your Budget Coach. I can talk through your own numbers and share ADHD-friendly budgeting ideas. I only use your data and a trusted knowledge base, never the open web — and if I don't have something, I'll say so. What's on your mind?",
};

/** Forget the saved conversation (e.g. on sign-out). */
export function clearCoachConversation() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export default function CoachConversation({
  userEmail,
  maxWidth = "sm",
}: {
  userEmail?: string;
  maxWidth?: "sm" | false;
}) {
  const [messages, setMessages] = useState<Msg[]>([GREETING]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const panel = maxWidth === false;

  // Load any saved conversation once, on the client (avoids hydration mismatch).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Msg[];
        if (Array.isArray(saved) && saved.length > 0) setMessages(saved);
      }
    } catch {
      /* ignore corrupt storage */
    }
  }, []);

  // Persist the conversation so it survives reloads and follows the user
  // between the floating coach and the full-screen page.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-50)));
    } catch {
      /* ignore quota / privacy-mode errors */
    }
  }, [messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  function newChat() {
    setMessages([GREETING]);
    setError(null);
    clearCoachConversation();
  }

  async function send(text: string) {
    const question = text.trim();
    if (!question || loading) return;
    setError(null);
    const nextMessages: Msg[] = [...messages, { role: "user", content: question }];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: data.reply || "Sorry, I didn't catch that.",
            sources: data.sources,
            usedPersonalData: data.usedPersonalData,
          },
        ]);
      }
    } catch {
      setError("Couldn't reach the coach. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  const showStarters = messages.length <= 1 && !loading;

  return (
    <Container
      maxWidth={maxWidth}
      disableGutters={panel}
      sx={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        height: "100%",
        py: panel ? 1 : 2,
        px: panel ? 1.5 : undefined,
      }}
    >
      {messages.length > 1 && (
        <Box sx={{ display: "flex", justifyContent: "flex-end", pb: 0.5 }}>
          <Button size="small" onClick={newChat}>
            New chat
          </Button>
        </Box>
      )}

      {/* Message thread */}
      <Box
        sx={{ flex: 1, overflowY: "auto", px: 0.5 }}
        aria-live="polite"
        aria-label="Conversation with Budget Coach"
      >
        <Stack spacing={1.5}>
          {messages.map((m, i) => (
            <MessageBubble key={i} msg={m} />
          ))}

          {loading && (
            <Paper
              elevation={0}
              sx={{
                alignSelf: "flex-start",
                maxWidth: "85%",
                p: 1.5,
                borderRadius: 3,
                border: 1,
                borderColor: "divider",
                bgcolor: "background.paper",
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={16} />
                <Typography variant="body2" color="text.secondary">
                  Looking at your numbers and the knowledge base…
                </Typography>
              </Stack>
            </Paper>
          )}
          <div ref={endRef} />
        </Stack>
      </Box>

      {/* Starter suggestions */}
      {showStarters && (
        <Box sx={{ py: 1 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Try asking:
          </Typography>
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {STARTERS.map((s) => (
              <Chip
                key={s}
                label={s}
                onClick={() => send(s)}
                variant="outlined"
                sx={{ height: "auto", py: 0.75, "& .MuiChip-label": { whiteSpace: "normal" } }}
              />
            ))}
          </Stack>
        </Box>
      )}

      {error && (
        <Alert severity="error" sx={{ my: 1 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Composer */}
      <Box
        component="form"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        sx={{ pt: 1, display: "flex", gap: 1, alignItems: "flex-end" }}
      >
        <TextField
          label="Message Budget Coach"
          placeholder="Ask about your money or budgeting…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          fullWidth
          multiline
          maxRows={4}
          disabled={loading}
        />
        <Button type="submit" variant="contained" disabled={loading || !input.trim()} sx={{ height: 56 }}>
          Send
        </Button>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ pt: 0.5, textAlign: "center" }}>
        Closed-RAG coach · answers only from your data + a trusted knowledge base
        {userEmail ? ` · ${userEmail}` : ""}
      </Typography>
    </Container>
  );
}

function MessageBubble({ msg }: { msg: Msg }) {
  const isUser = msg.role === "user";
  return (
    <Paper
      elevation={0}
      sx={{
        alignSelf: isUser ? "flex-end" : "flex-start",
        maxWidth: "85%",
        p: 1.5,
        borderRadius: 3,
        border: 1,
        borderColor: isUser ? "primary.main" : "divider",
        bgcolor: isUser ? "primary.main" : "background.paper",
        color: isUser ? "primary.contrastText" : "text.primary",
      }}
    >
      <Typography variant="body1" sx={{ whiteSpace: "pre-wrap" }}>
        {msg.content}
      </Typography>

      {!isUser && (msg.sources?.length || msg.usedPersonalData) && (
        <Box sx={{ mt: 1.25, pt: 1, borderTop: 1, borderColor: "divider" }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5 }}>
            Grounded in:
          </Typography>
          <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap">
            {msg.usedPersonalData && (
              <Chip size="small" color="secondary" variant="outlined" label="Your records" />
            )}
            {msg.sources?.map((s, i) => (
              <Chip key={i} size="small" variant="outlined" label={s.source} title={s.title} />
            ))}
          </Stack>
        </Box>
      )}
    </Paper>
  );
}
