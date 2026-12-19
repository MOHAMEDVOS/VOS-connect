"""The built-in lead statuses and the color palette. The frontend reads the palette from /api/public/config."""

NEW = "new"
INTERESTED = "interested"
NOT_INTERESTED = "not interested"
NEEDS_FOLLOW_UP = "needs follow-up"
NEEDS_REVIEW = "needs manual review"

BLUE, GREEN, AMBER, RED = "#2563eb", "#0f9d58", "#d97706", "#dc2626"
VIOLET, CYAN, PINK, SLATE = "#7c3aed", "#0891b2", "#db2777", "#64748b"

STATUS_COLORS = (BLUE, GREEN, AMBER, RED, VIOLET, CYAN, PINK, SLATE)
STATUS_COLOR_PATTERN = "^(" + "|".join(STATUS_COLORS) + ")$"

BUILTIN_STATUSES = (NEW, INTERESTED, NOT_INTERESTED, NEEDS_FOLLOW_UP, NEEDS_REVIEW)

# A tenant can override both the color and the AI hint in Settings.
BUILTIN_DEFAULTS = {
    NEW: (BLUE, "A fresh lead nobody has reviewed yet. The AI never picks this."),
    INTERESTED: (GREEN, "The homeowner is open to selling or talking further."),
    NOT_INTERESTED: (SLATE, "The homeowner is not interested."),
    NEEDS_FOLLOW_UP: (AMBER, "The homeowner asked for a callback."),
    NEEDS_REVIEW: (VIOLET, "The call was unclear, a wrong number, or not usable."),
}
