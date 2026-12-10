import { useState } from "react";
import { errorMessage, type SheetExport } from "../api";

/** Runs a Google Sheets export, opens the sheet it made, and keeps its link for a success note. */
export function useSheetExport(exportSheet: () => Promise<SheetExport>, setError: (message: string) => void) {
  const [exporting, setExporting] = useState(false);
  const [done, setDone] = useState<SheetExport | null>(null);

  async function run() {
    setExporting(true);
    setDone(null);
    try {
      const sheet = await exportSheet();
      setDone(sheet);
      window.open(sheet.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(errorMessage(e, "Could not create the Google Sheet"));
    } finally {
      setExporting(false);
    }
  }

  const message = done?.truncated
    ? "Sheet exported with the first 5,000 rows only. Narrow the filters to export the rest."
    : "Sheet has been exported.";
  return { exporting, url: done?.url ?? null, message, run };
}
