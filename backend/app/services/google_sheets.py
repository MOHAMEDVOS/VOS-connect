"""Creates formatted Google Sheets for Leads/Call History export, via the same
service-account pattern as vos-tool's lib/google_workspace.py: the service
account creates the file (inside a Shared Drive, which has pooled storage --
a bare service account has none of its own), then shares it with whichever
user clicked Export.
"""

import json
from typing import Any

from google.oauth2 import service_account
from googleapiclient.discovery import build

from app.config import get_settings

SCOPES = [
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/spreadsheets",
]

_NAVY = {"red": 0.102, "green": 0.188, "blue": 0.302}      # header background
_WHITE = {"red": 1, "green": 1, "blue": 1}                 # odd data rows
_PALE_BLUE = {"red": 0.910, "green": 0.937, "blue": 0.961}  # even data rows


def _credentials() -> service_account.Credentials:
    raw = get_settings().google_service_account_json
    if not raw:
        raise ValueError("GOOGLE_SERVICE_ACCOUNT_JSON is not configured")
    return service_account.Credentials.from_service_account_info(json.loads(raw), scopes=SCOPES)


def _build_drive(creds):
    return build("drive", "v3", credentials=creds, cache_discovery=False)


def _build_sheets(creds):
    return build("sheets", "v4", credentials=creds, cache_discovery=False)


def create_formatted_sheet(
    name: str, header: list[str], rows: list[list[Any]], share_with_email: str,
) -> str:
    """Create a Sheet with a navy header row and banded (two-tone) data rows,
    share it with share_with_email as an editor, and return its URL."""
    settings = get_settings()
    creds = _credentials()
    drive = _build_drive(creds)
    sheets = _build_sheets(creds)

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

    values = [[str(v) if v is not None else "" for v in row] for row in rows]
    sheets.spreadsheets().values().update(
        spreadsheetId=sheet_id,
        range="Sheet1!A1",
        valueInputOption="RAW",
        body={"values": [header] + values},
    ).execute()

    requests = [
        {
            "repeatCell": {
                "range": {"sheetId": 0, "startRowIndex": 0, "endRowIndex": 1,
                          "startColumnIndex": 0, "endColumnIndex": len(header)},
                "cell": {
                    "userEnteredFormat": {
                        "backgroundColor": _NAVY,
                        "textFormat": {"foregroundColor": _WHITE, "bold": True},
                        "horizontalAlignment": "CENTER",
                        "verticalAlignment": "MIDDLE",
                    }
                },
                "fields": "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)",
            }
        },
        {"updateSheetProperties": {
            "properties": {"sheetId": 0, "gridProperties": {"frozenRowCount": 1}},
            "fields": "gridProperties.frozenRowCount",
        }},
        {"updateDimensionProperties": {
            "range": {"sheetId": 0, "dimension": "ROWS", "startIndex": 0, "endIndex": 1},
            "properties": {"pixelSize": 32},
            "fields": "pixelSize",
        }},
    ]
    if values:
        requests.append({
            "addBanding": {
                "bandedRange": {
                    "range": {"sheetId": 0, "startRowIndex": 1, "endRowIndex": 1 + len(values),
                              "startColumnIndex": 0, "endColumnIndex": len(header)},
                    "rowProperties": {
                        "firstBandColor": _WHITE,
                        "secondBandColor": _PALE_BLUE,
                    },
                }
            }
        })
    requests.append({
        "autoResizeDimensions": {
            "dimensions": {"sheetId": 0, "dimension": "COLUMNS", "startIndex": 0, "endIndex": len(header)}
        }
    })
    sheets.spreadsheets().batchUpdate(spreadsheetId=sheet_id, body={"requests": requests}).execute()

    drive.permissions().create(
        fileId=sheet_id,
        body={"type": "user", "role": "writer", "emailAddress": share_with_email},
        sendNotificationEmail=False,
        supportsAllDrives=True,
    ).execute()

    return f"https://docs.google.com/spreadsheets/d/{sheet_id}/edit"
