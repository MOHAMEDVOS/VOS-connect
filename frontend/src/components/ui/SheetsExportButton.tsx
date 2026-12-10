/** "Export to Google Sheets" in Sheets green, with a small spreadsheet-page icon.
 *  Drawn inline (no brand icon set is installed); white page, green grid, so it
 *  reads on the green button in light and dark mode. */
export default function SheetsExportButton({
  onClick,
  exporting,
}: {
  onClick: () => void;
  exporting: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={exporting}
      className="flex items-center gap-2 rounded-full bg-[#188038] px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[#137333] disabled:opacity-60"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className="shrink-0">
        <path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#fff" />
        <path d="M14 2l5 5h-4a1 1 0 0 1-1-1V2z" fill="#a8d5b5" />
        <path d="M8 11h8v7H8zM8 14.5h8M12 11v7" fill="none" stroke="#188038" strokeWidth="1.4" />
      </svg>
      {exporting ? "Exporting…" : "Export to Google Sheets"}
    </button>
  );
}
