import React from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOptionalTheme } from "@/contexts/ThemeContext";
import "./AvowTheme.css";

export function AvowThemeToggle() {
  const context = useOptionalTheme();
  if (!context) return null;

  const isDark = context.theme === "dark";
  const action = isDark ? "Switch to light mode" : "Switch to dark mode";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="avow-theme-toggle size-11 shrink-0"
      aria-label={action}
      title={action}
      aria-pressed={isDark}
      onClick={() => context.setTheme(isDark ? "light" : "dark")}
    >
      {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}

export default AvowThemeToggle;
