"""The built-in lead statuses, named once. Default colours mirror frontend/src/lib/statusStyle.ts."""

NEW = "new"
INTERESTED = "interested"
NOT_INTERESTED = "not interested"
NEEDS_FOLLOW_UP = "needs follow-up"
NEEDS_REVIEW = "needs manual review"

# Palette for every status color; frontend/src/lib/statusStyle.ts and migrations 012/022 must match.
STATUS_COLORS = (
    "#2563eb", "#0f9d58", "#d97706", "#dc2626",
    "#7c3aed", "#0891b2", "#db2777", "#64748b",
)
STATUS_COLOR_PATTERN = "^(" + "|".join(STATUS_COLORS) + ")$"

BUILTIN_STATUSES = (NEW, INTERESTED, NOT_INTERESTED, NEEDS_FOLLOW_UP, NEEDS_REVIEW)

# key -> (default color, default "when the AI picks it"). A tenant can override both in Settings.
BUILTIN_DEFAULTS = {
    NEW: ("#2563eb", "A fresh lead nobody has reviewed yet. The AI never picks this."),
    INTERESTED: ("#0f9d58", "The homeowner is open to selling or talking further."),
    NOT_INTERESTED: ("#64748b", "The homeowner is not interested."),
    NEEDS_FOLLOW_UP: ("#d97706", "The homeowner asked for a callback."),
    NEEDS_REVIEW: ("#7c3aed", "The call was unclear, a wrong number, or not usable."),
}
