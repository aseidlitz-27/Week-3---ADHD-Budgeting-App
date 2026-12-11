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
import Snackbar from "@mui/material/Snackbar";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogActions from "@mui/material/DialogActions";

export type Source = { title: string; source: string };
export type Msg = {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  usedPersonalData?: boolean;
};

// Legacy key — earlier versions auto-saved the chat to the browser. We no
// longer write it; this constant exists only so sign-out can scrub any stale
// copy left on a device from before this change.
const LEGACY_STORAGE_KEY = "adhd-budget-coach-conversation";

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

/**
 * Scrub any conversation a previous version left in the browser (e.g. on
 * sign-out). Saved chats now live in the user's account, not localStorage,
 * so this only cleans up legacy data and never touches the saved copy.
 */
export function clearCoachConversation() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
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

  // Saved-chat state. A conversation is kept ONLY when the user saves it.
  const [hasSaved, setHasSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<null | "save" | "forget">(null);
  const [toast, setToast] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const panel = maxWidth === false;

  // On mount, scrub any legacy browser copy, then restore a saved chat from
  // the user's account if one exists. Nothing is written until the user saves.
  useEffect(() => {
    clearCoachConversation();
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/coach/conversation", { cache: "no-store" });
        if (!active || !res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          setMessages(data.messages as Msg[]);
          setHasSaved(true);
        }
      } catch {
        /* no saved chat / offline — start fresh */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Real exchange = anything past the opening greeting.
  const hasConversation = messages.length > 1;

  function newChat() {
    setMessages([GREETING]);
    setError(null);
  }

  async function saveChat() {
    setConfirm(null);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/coach/conversation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Couldn't save your chat. Please try again.");
      } else {
        setHasSaved(true);
        setToast("Chat saved to your account.");
      }
    } catch {
      setError("Couldn't reach the server to save your chat.");
    } finally {
      setSaving(false);
    }
  }

  async function forgetChat() {
    setConfirm(null);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/coach/conversation", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't remove your saved chat.");
      } else {
        setHasSaved(false);
        setToast("Saved chat removed.");
      }
    } catch {
      setError("Couldn't reach the server to remove your saved chat.");
    } finally {
      setSaving(false);
    }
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
      {/* Toolbar: save / forget / new chat */}
      {(hasConversation || hasSaved) && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            pb: 0.5,
          }}
        >
          <Box sx={{ minHeight: 24 }}>
            {hasSaved && (
              <Button
                size="small"
                color="inherit"
                onClick={() => setConfirm("forget")}
                disabled={saving}
                sx={{ color: "text.secondary" }}
              >
                Forget saved chat
              </Button>
            )}
          </Box>
          <Stack direction="row" spacing={1}>
            {hasConversation && (
              <Button
                size="small"
                variant="outlined"
                onClick={() => setConfirm("save")}
                disabled={saving || loading}
                startIcon={saving ? <CircularProgress size={14} /> : undefined}
              >
                Save chat
              </Button>
            )}
            {hasConversation && (
              <Button size="small" onClick={newChat} disabled={saving}>
                New chat
              </Button>
            )}
          </Stack>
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

      {/* Confirm save / forget */}
      <Dialog open={confirm !== null} onClose={() => setConfirm(null)}>
        <DialogTitle>{confirm === "forget" ? "Remove saved chat?" : "Save this chat?"}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {confirm === "forget"
              ? "Your saved conversation will be deleted from your account. This can't be undone."
              : "This conversation will be saved to your account. It'll be here when you log back in — on any device. Otherwise the chat is not kept after you leave."}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>Cancel</Button>
          {confirm === "forget" ? (
            <Button onClick={forgetChat} color="error" variant="contained" autoFocus>
              Remove
            </Button>
          ) : (
            <Button onClick={saveChat} variant="contained" autoFocus>
              Save chat
            </Button>
          )}
        </DialogActions>
      </Dialog>

      <Snackbar
        open={toast !== null}
        autoHideDuration={4000}
        onClose={() => setToast(null)}
        message={toast ?? ""}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      />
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
