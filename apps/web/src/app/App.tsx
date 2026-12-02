import { BrowserRouter, Route, Routes } from "react-router-dom";

import { ApprovalsPage } from "../features/officers/ApprovalsPage.js";
import { OperatorConsole } from "../features/operator/OperatorConsole.js";
import { PublicPage } from "../features/public/PublicPage.js";
import { Layout } from "./Layout.js";
import { NotFound } from "./NotFound.js";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<PublicPage />} />
          <Route path="operator" element={<OperatorConsole />} />
          <Route path="approvals" element={<ApprovalsPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
