"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import NextLink from "next/link";
import Fab from "@mui/material/Fab";
import Drawer from "@mui/material/Drawer";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import ChatBubbleOutlineIcon from "@mui/icons-material/ChatBubbleOutline";
import CloseIcon from "@mui/icons-material/Close";
import OpenInFullIcon from "@mui/icons-material/OpenInFull";
import { createClient } from "@/lib/supabase/client";
import CoachConversation, { clearCoachConversation } from "@/components/chat/CoachConversation";

// Public / auth screens, and the dedicated full-screen coach, never show the bubble.
const HIDE_PREFIXES = ["/login", "/signup", "/forgot-password", "/reset-password", "/auth", "/chat"];

/**
 * Global, persistent Budget Coach.
 *
 * Mounted once in the root layout, so a logged-in user can open the coach from
 * any screen without leaving their current page, and the conversation stays put
 * as they move around. Hidden on public screens and on the full-screen /chat page.
 */
export default function CoachWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [email, setEmail] = useState<string | undefined>(undefined);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      setAuthed(!!data.user);
      setEmail(data.user?.email ?? undefined);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setAuthed(!!session?.user);
      setEmail(session?.user?.email ?? undefined);
      if (event === "SIGNED_OUT" || !session?.user) {
        setOpen(false);
        clearCoachConversation();
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const hidden =
    pathname === "/" ||
    HIDE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));

  if (!authed || hidden) return null;

  return (
    <>
      {!open && (
        <Fab
          color="primary"
          aria-label="Open Budget Coach"
          onClick={() => setOpen(true)}
          sx={{
            position: "fixed",
            bottom: { xs: 16, sm: 24 },
            right: { xs: 16, sm: 24 },
            zIndex: (t) => t.zIndex.drawer + 1,
          }}
        >
          <ChatBubbleOutlineIcon />
        </Fab>
      )}

      <Drawer
        anchor="right"
        open={open}
        onClose={() => setOpen(false)}
        keepMounted
        PaperProps={{
          sx: {
            width: { xs: "100%", sm: 420 },
            maxWidth: "100%",
            display: "flex",
            flexDirection: "column",
          },
        }}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            px: 2,
            py: 1.5,
            bgcolor: "primary.main",
            color: "primary.contrastText",
          }}
        >
          <ChatBubbleOutlineIcon fontSize="small" />
          <Typography variant="h3" component="h2" sx={{ flexGrow: 1, fontSize: "1.1rem", m: 0 }}>
            Budget Coach
          </Typography>
          <IconButton
            component={NextLink}
            href="/chat"
            aria-label="Open full-screen coach"
            size="small"
            sx={{ color: "primary.contrastText" }}
          >
            <OpenInFullIcon fontSize="small" />
          </IconButton>
          <IconButton
            onClick={() => setOpen(false)}
            aria-label="Close Budget Coach"
            size="small"
            sx={{ color: "primary.contrastText" }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <CoachConversation userEmail={email} maxWidth={false} />
        </Box>
      </Drawer>
    </>
  );
}
