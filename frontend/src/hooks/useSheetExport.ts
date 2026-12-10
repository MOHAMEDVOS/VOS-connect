import { useState } from "react";
import { errorMessage } from "../api";

/** Runs a Google Sheets export, opens the sheet it made, and keeps its link for a success note. */
export function useSheetExport(exportSheet: () => Promise<{ url: string }>, setError: (message: string) => void) {
  const [exporting, setExporting] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  async function run() {
    setExporting(true);
    setUrl(null);
    try {
      const sheet = await exportSheet();
      setUrl(sheet.url);
      window.open(sheet.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(errorMessage(e, "Could not create the Google Sheet"));
    } finally {
      setExporting(false);
    }
  }

  return { exporting, url, run };
}
