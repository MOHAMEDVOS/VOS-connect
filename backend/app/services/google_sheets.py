"""Creates the formatted Leads export Sheet. The service account creates it in a Shared Drive (pooled storage) and shares it with whoever clicked Export."""

import json
import logging
from datetime import datetime, timezone
from typing import Any, NamedTuple

from google.oauth2 import service_account
from googleapiclient.discovery import build

from app.config import get_settings
from app.models.statuses import INTERESTED, NEW, NOT_INTERESTED
from app.services.phone import display_phone

log = logging.getLogger(__name__)

EXPORT_ROW_LIMIT = 5000

SCOPES = [
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/spreadsheets",
]

_NAVY = {"red": 0.090, "green": 0.161, "blue": 0.263}
_WHITE = {"red": 1, "green": 1, "blue": 1}
_PALE_BLUE = {"red": 0.906, "green": 0.929, "blue": 0.953}

# (background, text) per status; a tenant's custom status uses _STATUS_DEFAULT
_RED = ({"red": 0.980, "green": 0.827, "blue": 0.823}, {"red": 0.635, "green": 0.122, "blue": 0.122})
_STATUS_COLORS = {
    INTERESTED: ({"red": 0.816, "green": 0.925, "blue": 0.843}, {"red": 0.102, "green": 0.408, "blue": 0.165}),
    NOT_INTERESTED: _RED,
    NEW:        ({"red": 0.816, "green": 0.878, "blue": 0.973}, {"red": 0.102, "green": 0.282, "blue": 0.573}),
}
_STATUS_DEFAULT = ({"red": 0.918, "green": 0.902, "blue": 0.973}, {"red": 0.329, "green": 0.235, "blue": 0.573})
_FLAG_YES = _RED
_FLAG_NO = ({"red": 0.906, "green": 0.953, "blue": 0.918}, {"red": 0.188, "green": 0.467, "blue": 0.251})

_SHEETS_EPOCH = datetime(1899, 12, 30)


class Column(NamedTuple):
    header: str
    kind: str  # "text" | "phone" | "datetime" | "number" | "status" | "flag"


class SheetsNotConfigured(Exception):
    """No service account is set, so exports are unavailable."""


def _credentials() -> service_account.Credentials:
    raw = get_settings().google_service_account_json
    if not raw:
        raise SheetsNotConfigured(
            "Google Sheets export is not set up. Set GOOGLE_SERVICE_ACCOUNT_JSON "
            "in the server environment, then restart."
        )
    return service_account.Credentials.from_service_account_info(json.loads(raw), scopes=SCOPES)


def _build_drive(creds):
    return build("drive", "v3", credentials=creds, cache_discovery=False)


def _navy_band(start_row: int, end_row: int, n_cols: int, font_size: int | None = None) -> dict:
    text = {"foregroundColor": _WHITE, "bold": True} | ({"fontSize": font_size} if font_size else {})
    return {"repeatCell": {
        "range": {"sheetId": 0, "startRowIndex": start_row, "endRowIndex": end_row,
                  "startColumnIndex": 0, "endColumnIndex": n_cols},
        "cell": {"userEnteredFormat": {
            "backgroundColor": _NAVY, "textFormat": text,
            "horizontalAlignment": "CENTER", "verticalAlignment": "MIDDLE",
        }},
        "fields": "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)",
    }}


def _to_serial(dt: datetime) -> float:
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return (dt - _SHEETS_EPOCH).total_seconds() / 86400


def _cell_value(value: Any, kind: str) -> Any:
    if value is None:
        return ""
    if kind == "phone":
        return display_phone(value)
    if kind == "datetime":
        return _to_serial(value) if isinstance(value, datetime) else value
    if kind == "flag":
        return "Yes" if value else "No"
    if kind == "number":
        return value
    return str(value)


def create_formatted_sheet(
    name: str, columns: list[Column], rows: list[list[Any]], share_with_email: str,
    team_emails: list[str] = (),
) -> str:
    """Create and format the Sheet, share it with the exporter and team_emails, and return its URL."""
    settings = get_settings()
    creds = _credentials()
    drive = _build_drive(creds)
    sheets = build("sheets", "v4", credentials=creds, cache_discovery=False)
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
        _navy_band(0, 1, n_cols, font_size=14),
        {"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "ROWS", "startIndex": 0, "endIndex": 1},
            "properties": {"pixelSize": 36}, "fields": "pixelSize",
        }},
        _navy_band(HEADER_ROW_INDEX, first_data_row, n_cols),
        {"updateSheetProperties": {
            "properties": {"sheetId": 0, "gridProperties": {"frozenRowCount": first_data_row}},
            "fields": "gridProperties.frozenRowCount",
        }},
        {"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "ROWS", "startIndex": HEADER_ROW_INDEX, "endIndex": first_data_row},
            "properties": {"pixelSize": 30}, "fields": "pixelSize",
        }},
    ]
    if data_rows:
        last_row = first_data_row + len(data_rows)
        requests.append({"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "ROWS", "startIndex": first_data_row, "endIndex": last_row},
            "properties": {"pixelSize": 28}, "fields": "pixelSize",
        }})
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
            elif col.kind in ("status", "flag"):
                # shortcut: one repeatCell per coloured cell; past EXPORT_ROW_LIMIT, group same-colour runs.
                for row_i, row in enumerate(rows):
                    raw = row[col_i]
                    if col.kind == "status":
                        bg, fg = _STATUS_COLORS.get(str(raw).lower(), _STATUS_DEFAULT)
                    else:   # a set flag is bad news, e.g. Needs Attention
                        bg, fg = _FLAG_YES if raw else _FLAG_NO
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

    # pad after autoResize, which fits content too tightly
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

    share(share_with_email)  # the exporter must get it, so this may fail the export
    for email in {e.lower() for e in team_emails} - {share_with_email.lower()}:
        try:
            share(email)
        except Exception:  # e.g. no Google account: skip it, don't fail the export
            log.warning("could not share export %s with a team member", sheet_id, exc_info=True)

    return f"https://docs.google.com/spreadsheets/d/{sheet_id}/edit"
