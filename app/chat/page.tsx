import { redirect } from "next/navigation";
import NextLink from "next/link";
import AppBar from "@mui/material/AppBar";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import { createClient } from "@/lib/supabase/server";
import ChatClient from "@/components/chat/ChatClient";

export default async function ChatPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/chat");

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100dvh", bgcolor: "background.default" }}>
      <AppBar position="static" color="primary" elevation={0}>
        <Toolbar sx={{ gap: 2, flexWrap: "wrap" }}>
          <Typography variant="h3" component="h1" sx={{ flexGrow: 1, color: "primary.contrastText" }}>
            Budget Coach
          </Typography>
          <Link component={NextLink} href="/dashboard" sx={{ color: "primary.contrastText" }}>
            Back to dashboard
          </Link>
          <form action="/auth/signout" method="post">
            <Button type="submit" size="small" sx={{ color: "primary.contrastText" }}>
              Log out
            </Button>
          </form>
        </Toolbar>
      </AppBar>
      <ChatClient userEmail={user.email ?? undefined} />
    </Box>
  );
}
