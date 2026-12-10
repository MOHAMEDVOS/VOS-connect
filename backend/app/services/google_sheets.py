"""Creates formatted Google Sheets for Leads/Call History export, via the same
service-account pattern as vos-tool's lib/google_workspace.py: the service
account creates the file (inside a Shared Drive, which has pooled storage --
a bare service account has none of its own), then shares it with whichever
user clicked Export.
"""

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, NamedTuple

from google.oauth2 import service_account
from googleapiclient.discovery import build

from app.config import get_settings
from app.models.statuses import INTERESTED, NEW, NOT_INTERESTED

log = logging.getLogger(__name__)

EXPORT_ROW_LIMIT = 5000

SCOPES = [
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/spreadsheets",
]

_NAVY = {"red": 0.090, "green": 0.161, "blue": 0.263}        # header / title background
_WHITE = {"red": 1, "green": 1, "blue": 1}
_PALE_BLUE = {"red": 0.906, "green": 0.929, "blue": 0.953}   # even data rows

# Status / flag color pairs: (background, text). Anything not listed (a
# tenant's own custom status) falls back to _STATUS_DEFAULT.
_STATUS_COLORS = {
    INTERESTED: ({"red": 0.816, "green": 0.925, "blue": 0.843}, {"red": 0.102, "green": 0.408, "blue": 0.165}),
    NOT_INTERESTED: ({"red": 0.980, "green": 0.827, "blue": 0.823}, {"red": 0.635, "green": 0.122, "blue": 0.122}),
    NEW:        ({"red": 0.816, "green": 0.878, "blue": 0.973}, {"red": 0.102, "green": 0.282, "blue": 0.573}),
}
_STATUS_DEFAULT = ({"red": 0.918, "green": 0.902, "blue": 0.973}, {"red": 0.329, "green": 0.235, "blue": 0.573})
_FLAG_YES = ({"red": 0.980, "green": 0.827, "blue": 0.823}, {"red": 0.635, "green": 0.122, "blue": 0.122})
_FLAG_NO = ({"red": 0.906, "green": 0.953, "blue": 0.918}, {"red": 0.188, "green": 0.467, "blue": 0.251})

_SHEETS_EPOCH = datetime(1899, 12, 30)


class Column(NamedTuple):
    header: str
    kind: str  # "text" | "phone" | "datetime" | "number" | "status" | "flag"


def _credentials() -> service_account.Credentials:
    raw = get_settings().google_service_account_json
    if not raw:
        raise ValueError("GOOGLE_SERVICE_ACCOUNT_JSON is not configured")
    return service_account.Credentials.from_service_account_info(json.loads(raw), scopes=SCOPES)


def _build_drive(creds):
    return build("drive", "v3", credentials=creds, cache_discovery=False)


def _build_sheets(creds):
    return build("sheets", "v4", credentials=creds, cache_discovery=False)


def _fmt_phone(e164: str | None) -> str:
    if not e164:
        return ""
    digits = re.sub(r"\D", "", e164)
    if len(digits) == 11 and digits[0] == "1":
        digits = digits[1:]
    if len(digits) == 10:
        return f"({digits[0:3]}) {digits[3:6]}-{digits[6:10]}"
    return e164


def _to_serial(dt: datetime) -> float:
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return (dt - _SHEETS_EPOCH).total_seconds() / 86400


def _cell_value(value: Any, kind: str) -> Any:
    if value is None:
        return ""
    if kind == "phone":
        return _fmt_phone(value)
    if kind == "datetime":
        return _to_serial(value) if isinstance(value, datetime) else value
    if kind in ("flag", "flag_ok"):
        return "Yes" if value else "No"
    if kind == "number":
        return value
    return str(value)


def create_formatted_sheet(
    name: str, columns: list[Column], rows: list[list[Any]], share_with_email: str,
    team_emails: list[str] = (),
) -> str:
    """Create a Sheet with a title banner, a navy header row, banded (two-tone)
    data rows, and color-coded status/flag cells; share it as an editor with
    share_with_email and every address in team_emails; return its URL."""
    settings = get_settings()
    creds = _credentials()
    drive = _build_drive(creds)
    sheets = _build_sheets(creds)
    n_cols = len(columns)

    file = drive.files().create(
        body={
            "name": name,
            "mimeType": "application/vnd.google-apps.spreadsheet",
            "parents": [settings.google_exports_folder_id],
        },
        supportsAllDrives=True,
        fields="id",
    ).execute()
    sheet_id = file["id"]

    title_row = [name] + [""] * (n_cols - 1)
    header_row = [c.header for c in columns]
    data_rows = [[_cell_value(v, c.kind) for v, c in zip(row, columns)] for row in rows]

    sheets.spreadsheets().values().update(
        spreadsheetId=sheet_id,
        range="Sheet1!A1",
        valueInputOption="RAW",
        body={"values": [title_row, header_row] + data_rows},
    ).execute()

    HEADER_ROW_INDEX = 1  # 0-based; row 0 is the title banner
    first_data_row = HEADER_ROW_INDEX + 1

    requests = [
        {"mergeCells": {"range": {"sheetId": 0, "startRowIndex": 0, "endRowIndex": 1,
                                   "startColumnIndex": 0, "endColumnIndex": n_cols}, "mergeType": "MERGE_ALL"}},
        {"repeatCell": {
            "range": {"sheetId": 0, "startRowIndex": 0, "endRowIndex": 1, "startColumnIndex": 0, "endColumnIndex": n_cols},
            "cell": {"userEnteredFormat": {
                "backgroundColor": _NAVY,
                "textFormat": {"foregroundColor": _WHITE, "bold": True, "fontSize": 14},
                "horizontalAlignment": "CENTER", "verticalAlignment": "MIDDLE",
            }},
            "fields": "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)",
        }},
        {"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "ROWS", "startIndex": 0, "endIndex": 1},
            "properties": {"pixelSize": 36}, "fields": "pixelSize",
        }},
        {"repeatCell": {
            "range": {"sheetId": 0, "startRowIndex": HEADER_ROW_INDEX, "endRowIndex": first_data_row,
                      "startColumnIndex": 0, "endColumnIndex": n_cols},
            "cell": {"userEnteredFormat": {
                "backgroundColor": _NAVY,
                "textFormat": {"foregroundColor": _WHITE, "bold": True},
                "horizontalAlignment": "CENTER", "verticalAlignment": "MIDDLE",
            }},
            "fields": "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)",
        }},
        {"updateSheetProperties": {
            "properties": {"sheetId": 0, "gridProperties": {"frozenRowCount": first_data_row}},
            "fields": "gridProperties.frozenRowCount",
        }},
        {"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "ROWS", "startIndex": HEADER_ROW_INDEX, "endIndex": first_data_row},
            "properties": {"pixelSize": 30}, "fields": "pixelSize",
        }},
    ]
    if rows:
        requests.append({"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "ROWS", "startIndex": first_data_row, "endIndex": first_data_row + len(rows)},
            "properties": {"pixelSize": 28}, "fields": "pixelSize",
        }})

    if data_rows:
        last_row = first_data_row + len(data_rows)
        requests.append({"addBanding": {"bandedRange": {
            "range": {"sheetId": 0, "startRowIndex": first_data_row, "endRowIndex": last_row,
                      "startColumnIndex": 0, "endColumnIndex": n_cols},
            "rowProperties": {"firstBandColor": _WHITE, "secondBandColor": _PALE_BLUE},
        }}})

        for col_i, col in enumerate(columns):
            if col.kind == "datetime":
                requests.append({"repeatCell": {
                    "range": {"sheetId": 0, "startRowIndex": first_data_row, "endRowIndex": last_row,
                              "startColumnIndex": col_i, "endColumnIndex": col_i + 1},
                    "cell": {"userEnteredFormat": {
                        "numberFormat": {"type": "DATE_TIME", "pattern": "mmm d, yyyy h:mm am/pm"},
                        "horizontalAlignment": "CENTER",
                    }},
                    "fields": "userEnteredFormat(numberFormat,horizontalAlignment)",
                }})
            elif col.kind in ("status", "flag", "flag_ok"):
                # shortcut: one repeatCell per coloured cell; past EXPORT_ROW_LIMIT, group same-colour runs.
                if col.kind == "status":
                    palette = _STATUS_COLORS
                elif col.kind == "flag":
                    palette = {"Yes": _FLAG_YES, "No": _FLAG_NO}      # Yes = bad (e.g. Needs Attention)
                else:
                    palette = {"Yes": _FLAG_NO, "No": _FLAG_YES}      # Yes = good (e.g. Answered)
                for row_i, row in enumerate(rows):
                    raw = row[col_i]
                    key = str(raw).lower() if col.kind == "status" else ("Yes" if raw else "No")
                    bg, fg = palette.get(key, _STATUS_DEFAULT) if col.kind == "status" else palette[key]
                    sheet_row = first_data_row + row_i
                    requests.append({"repeatCell": {
                        "range": {"sheetId": 0, "startRowIndex": sheet_row, "endRowIndex": sheet_row + 1,
                                  "startColumnIndex": col_i, "endColumnIndex": col_i + 1},
                        "cell": {"userEnteredFormat": {
                            "backgroundColor": bg,
                            "textFormat": {"foregroundColor": fg, "bold": True},
                            "horizontalAlignment": "CENTER",
                        }},
                        "fields": "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)",
                    }})

        requests.append({"setBasicFilter": {"filter": {"range": {
            "sheetId": 0, "startRowIndex": HEADER_ROW_INDEX, "endRowIndex": last_row,
            "startColumnIndex": 0, "endColumnIndex": n_cols,
        }}}})

    requests.append({"autoResizeDimensions": {
        "dimensions": {"sheetId": 0, "dimension": "COLUMNS", "startIndex": 0, "endIndex": n_cols}
    }})

    sheets.spreadsheets().batchUpdate(spreadsheetId=sheet_id, body={"requests": requests}).execute()

    # autoResize fits content exactly, which looks cramped; pad every column once the widths are known.
    sheet_meta = sheets.spreadsheets().get(
        spreadsheetId=sheet_id, fields="sheets.data.columnMetadata",
    ).execute()
    column_widths = sheet_meta["sheets"][0]["data"][0]["columnMetadata"]
    padding_requests = [
        {"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "COLUMNS", "startIndex": i, "endIndex": i + 1},
            "properties": {"pixelSize": column_widths[i]["pixelSize"] + 28},
            "fields": "pixelSize",
        }}
        for i in range(n_cols)
    ]
    sheets.spreadsheets().batchUpdate(spreadsheetId=sheet_id, body={"requests": padding_requests}).execute()

    def share(email: str) -> None:
        drive.permissions().create(
            fileId=sheet_id,
            body={"type": "user", "role": "writer", "emailAddress": email},
            sendNotificationEmail=False,
            supportsAllDrives=True,
        ).execute()

    share(share_with_email)  # the person exporting must get it, so this one may fail the export
    for email in {e.lower() for e in team_emails} - {share_with_email.lower()}:
        try:
            share(email)
        except Exception:  # e.g. an address with no Google account: skip it, don't fail everyone's export
            log.warning("could not share export %s with a team member", sheet_id, exc_info=True)

    return f"https://docs.google.com/spreadsheets/d/{sheet_id}/edit"
