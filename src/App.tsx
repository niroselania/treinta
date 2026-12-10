import { HashRouter, Route, Routes } from "react-router-dom";
import { MotionConfig } from "motion/react";
import { ConfirmDialogProvider } from "@/components/confirm-dialog";
import { AppShell } from "@/components/app-shell";
import { HomePage } from "@/pages/home";

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ConfirmDialogProvider>
        <HashRouter>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route index element={<HomePage />} />
              <Route path="*" element={<HomePage />} />
            </Route>
          </Routes>
        </HashRouter>
      </ConfirmDialogProvider>
    </MotionConfig>
  );
}
