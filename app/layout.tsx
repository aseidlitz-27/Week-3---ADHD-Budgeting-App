import type { Metadata, Viewport } from "next";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v14-appRouter";
import { ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import theme from "./theme";
import CoachWidget from "@/components/chat/CoachWidget";

export const metadata: Metadata = {
  title: "ADHD Budget — money that carries the mental load",
  description:
    "A calm budgeting app for adults with ADHD. It does the remembering, tracking, and timing for you.",
};

export const viewport: Viewport = {
  themeColor: "#00695f",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppRouterCacheProvider>
          <ThemeProvider theme={theme}>
            <CssBaseline />
            {children}
            <CoachWidget />
          </ThemeProvider>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
