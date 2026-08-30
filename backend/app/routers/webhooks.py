"""Carrier webhook endpoints.

These are called by Twilio, never by our own frontend, so they are
authenticated by signature rather than by JWT.

Order of operations is deliberate: verify, record the lead, *then* return
routing instructions. Attribution is the reason the tracking number exists, so
it must not depend on whether the client actually picks up.
"""

import logging
from datetime import UTC, datetime
from xml.sax.saxutils import escape

from fastapi import APIRouter, Request, Response

from app.config import get_settings
from app.services import ingest
from app.services.phone import to_e164
from app.services.signatures import verify_twilio

log = logging.getLogger(__name__)
router = APIRouter(prefix="/webhooks", tags=["webhooks"])

# Twilio expects TwiML back from a voice/SMS webhook. An empty <Response/> means
# "do nothing further", which is what we want after logging an inbound text.
_EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response/>'


def _twiml(body: str) -> Response:
    return Response(
        content=f'<?xml version="1.0" encoding="UTF-8"?><Response>{body}</Response>',
        media_type="application/xml",
    )


async def _twilio_form(request: Request) -> dict[str, str] | None:
    """Parse and signature-check a Twilio callback. None means reject."""
    form = {k: str(v) for k, v in (await request.form()).items()}
    settings = get_settings()
    # Twilio signs the full URL *including* the query string. Dropping it makes
    # every callback that carries a query param (the whisper hop) fail to verify.
    url = settings.public_base_url.rstrip("/") + request.url.path
    if request.url.query:
        url += f"?{request.url.query}"
    if not verify_twilio(request.headers.get("X-Twilio-Signature"), url, form):
        log.warning("rejected twilio webhook with bad signature at %s", request.url.path)
        return None
    return form


@router.post("/twilio/voice")
async def twilio_voice(request: Request) -> Response:
    """A homeowner dialled a tracking number.

    We log the lead, then hand Twilio a <Dial> that forwards to the client.
    callerId is set to the homeowner's own number so the client's phone shows
    who is really calling and a callback goes straight to them -- the platform
    stays a measurement layer, not a party to the conversation.
    """
    form = await _twilio_form(request)
    if form is None:
        return Response(status_code=403, content="invalid signature")

    tracking = to_e164(form.get("To"))
    homeowner = to_e164(form.get("From"))
    call_sid = form.get("CallSid", "")

    try:
        target = await ingest.resolve_target(tracking)
        await ingest.record_contact(
            target=target,
            homeowner_e164=homeowner,
            kind="call",
            direction="inbound",
            occurred_at=datetime.now(UTC),
            provider_event_id=call_sid,
            provider="twilio",
        )
    except ingest.UnknownTrackingNumber as exc:
        # Never drop the caller because our bookkeeping failed.
        log.error("unattributed inbound call to %s: %s", tracking, exc)
        return _twiml("<Say>Sorry, this number is not in service.</Say><Hangup/>")

    settings = get_settings()
    base = settings.public_base_url.rstrip("/")

    # Consent announcement plays to the homeowner before the bridge, and only
    # when this number actually records.
    announce = (
        f"<Say>{escape(settings.recording_announcement)}</Say>"
        if target.record_calls and settings.recording_announcement
        else ""
    )
    recording = (
        f' record="record-from-answer-dual"'
        f' recordingStatusCallback="{base}/webhooks/twilio/recording"'
        f' recordingStatusCallbackEvent="completed"'
        if target.record_calls
        else ""
    )
    # The whisper rides on <Number>, so only the client hears it as they answer.
    whisper = (
        f' url="{base}/webhooks/twilio/whisper?number_id={target.tracking_number_id}"'
        if target.whisper_message
        else ""
    )
    return _twiml(
        f"{announce}"
        f'<Dial callerId="{escape(homeowner)}" answerOnBridge="true" timeout="25"'
        f"{recording}"
        f' action="{base}/webhooks/twilio/voice/status">'
        f"<Number{whisper}>{escape(target.destination_e164)}</Number>"
        f"</Dial>"
    )


@router.post("/twilio/whisper")
async def twilio_whisper(request: Request) -> Response:
    """Played to the client as they pick up; the homeowner never hears it.

    Twilio fetches this when the destination answers, so it is a separate hop
    from the main voice webhook.
    """
    form = await _twilio_form(request)
    if form is None:
        return Response(status_code=403, content="invalid signature")

    number_id = request.query_params.get("number_id", "")
    message = await ingest.whisper_for_number(number_id)
    if not message:
        return Response(content=_EMPTY_TWIML, media_type="application/xml")
    return _twiml(f"<Say>{escape(message)}</Say>")


@router.post("/twilio/voice/status")
async def twilio_voice_status(request: Request) -> Response:
    """Call finished -- attach duration and whether the client actually answered."""
    form = await _twilio_form(request)
    if form is None:
        return Response(status_code=403, content="invalid signature")

    call_sid = form.get("CallSid", "")
    status = form.get("DialCallStatus") or form.get("CallStatus") or ""
    duration = form.get("DialCallDuration") or form.get("CallDuration")

    try:
        target = await ingest.resolve_target(to_e164(form.get("To")))
        await ingest.record_contact(
            target=target,
            homeowner_e164=to_e164(form.get("From")),
            kind="call",
            direction="inbound",
            occurred_at=datetime.now(UTC),
            provider_event_id=call_sid,
            provider="twilio",
            duration_seconds=int(duration) if duration and duration.isdigit() else None,
            was_answered=(status == "completed"),
        )
    except ingest.UnknownTrackingNumber as exc:
        log.error("status callback for unattributed call %s: %s", call_sid, exc)

    return Response(content=_EMPTY_TWIML, media_type="application/xml")


@router.post("/twilio/recording")
async def twilio_recording(request: Request) -> Response:
    """Recording is ready -- attach its URL to the call we already logged."""
    form = await _twilio_form(request)
    if form is None:
        return Response(status_code=403, content="invalid signature")

    call_sid = form.get("CallSid", "")
    recording_url = form.get("RecordingUrl")
    duration = form.get("RecordingDuration")
    if not (call_sid and recording_url):
        return Response(content=_EMPTY_TWIML, media_type="application/xml")

    # The recording callback carries no To/From, so go via the call we stored.
    await ingest.attach_recording(
        provider="twilio",
        provider_event_id=call_sid,
        recording_url=recording_url,
        duration_seconds=int(duration) if duration and duration.isdigit() else None,
    )
    return Response(content=_EMPTY_TWIML, media_type="application/xml")


@router.post("/twilio/sms")
async def twilio_sms(request: Request) -> Response:
    """A homeowner texted a tracking number.

    We store the message, then relay it to the client with the homeowner's real
    number in the text, so the client replies to the homeowner directly rather
    than through us.
    """
    form = await _twilio_form(request)
    if form is None:
        return Response(status_code=403, content="invalid signature")

    tracking = to_e164(form.get("To"))
    homeowner = to_e164(form.get("From"))
    body = form.get("Body", "")
    message_sid = form.get("MessageSid") or form.get("SmsSid", "")

    try:
        target = await ingest.resolve_target(tracking)
        await ingest.record_contact(
            target=target,
            homeowner_e164=homeowner,
            kind="sms",
            direction="inbound",
            occurred_at=datetime.now(UTC),
            provider_event_id=message_sid,
            provider="twilio",
            body=body,
        )
    except ingest.UnknownTrackingNumber as exc:
        log.error("unattributed inbound sms to %s: %s", tracking, exc)
        return Response(content=_EMPTY_TWIML, media_type="application/xml")

    if not target.forward_sms:
        return Response(content=_EMPTY_TWIML, media_type="application/xml")

    from app.services.twilio_client import send_sms

    await send_sms(
        from_e164=tracking,
        to_e164=target.destination_e164,
        body=f"New campaign lead from {homeowner}:\n\n{body}\n\n"
             f"Reply directly to {homeowner}.",
    )
    return Response(content=_EMPTY_TWIML, media_type="application/xml")
