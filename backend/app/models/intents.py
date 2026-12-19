"""What the AI can say a homeowner wants: the lead status each intent sets, and the label the dashboard shows."""

from app.models.statuses import INTERESTED, NEEDS_FOLLOW_UP, NEEDS_REVIEW, NOT_INTERESTED

STATUS_FOR_INTENT = {
    "interested": INTERESTED,
    "not_interested": NOT_INTERESTED,
    "callback_requested": NEEDS_FOLLOW_UP,
    "unclear": NEEDS_REVIEW,
    "wrong_number": NEEDS_REVIEW,
}
INTENTS = tuple(STATUS_FOR_INTENT)
INTENT_LABELS = {
    "interested": "Interested",
    "not_interested": "Not interested",
    "wrong_number": "Wrong number",
    "callback_requested": "Callback requested",
    "unclear": "Unclear",
}
assert INTENT_LABELS.keys() == STATUS_FOR_INTENT.keys(), "every intent needs a label"
