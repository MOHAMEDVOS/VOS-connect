"""WHERE-clause builder shared by the list endpoints. It numbers the $n placeholders itself, so filters never count them by hand."""

from datetime import date

from fastapi import HTTPException, status

from app.services.phone import phone_search_pattern

# the signed-in tenant's zone; only valid inside tenant_tx, which sets app.tenant_id
_TENANT_ZONE = "(SELECT timezone FROM tenants WHERE id = current_setting('app.tenant_id', true)::uuid)"


def check_date_range(date_from: date | None = None, date_to: date | None = None) -> tuple[date | None, date | None]:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "From date is after To date")
    return date_from, date_to


class Where:
    def __init__(self) -> None:
        self.args: list = []
        self._parts: list[str] = []

    def add(self, template: str, value) -> None:
        """template holds {p} where the value's placeholder goes."""
        self.args.append(value)
        self._parts.append(template.format(p=f"${len(self.args)}"))

    def equals(self, column: str, value) -> None:
        """Filter only when value is set (None and "" mean no filter)."""
        if value:
            self.add(f"{column} = {{p}}", value)

    def phone(self, q: str | None, column: str) -> None:
        if pattern := phone_search_pattern(q):
            self.add(f"{column} LIKE {{p}}", pattern)

    def day_range(self, column: str, date_from: date | None, date_to: date | None) -> None:
        """Inclusive days, read in the tenant's time zone (the same days the dashboard counts)."""
        if date_from:
            self.add(f"{column} >= {{p}}::date::timestamp AT TIME ZONE {_TENANT_ZONE}", date_from)
        if date_to:
            self.add(f"{column} < ({{p}}::date + 1)::timestamp AT TIME ZONE {_TENANT_ZONE}", date_to)

    def sql(self) -> tuple[str, list]:
        return (f"WHERE {' AND '.join(self._parts)}" if self._parts else ""), self.args
