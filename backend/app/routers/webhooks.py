"""Twilio webhooks, authenticated by signature rather than JWT. Each records the lead before replying with TwiML."""

import logging
from datetime import UTC, datetime
from xml.sax.saxutils import escape

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from app.config import get_settings
from app.services import ingest, recording_store, transcription, webhook_urls
from app.services.phone import to_e164
from app.services.signatures import BadSignature, verify_twilio
from app.services.twilio_client import PROVIDER, send_sms

log = logging.getLogger(__name__)
router = APIRouter(tags=["webhooks"])


def _twiml(body: str = "") -> Response:
    """TwiML reply; an empty <Response> tells Twilio to do nothing further."""
    return Response(
        content=f'<?xml version="1.0" encoding="UTF-8"?><Response>{body}</Response>',
        media_type="application/xml",
    )


def _parse_int(value: str | None) -> int | None:
    return int(value) if value and value.isdigit() else None


async def twilio_form(request: Request) -> dict[str, str]:
    """Verify the Twilio signature and return the form; every webhook depends on it."""
    form = {k: str(v) for k, v in (await request.form()).items()}
    # Twilio signs the query string too: dropping it breaks the whisper hop
    url = webhook_urls.webhook_url(request.url.path)
    if request.url.query:
        url += f"?{request.url.query}"
    if not verify_twilio(request.headers.get("X-Twilio-Signature"), url, form):
        log.warning("rejected twilio webhook with bad signature at %s", request.url.path)
        raise BadSignature
    return form


@router.post(webhook_urls.VOICE)
async def twilio_voice(form: dict[str, str] = Depends(twilio_form)) -> Response:
    """Log the lead, then <Dial> the client with the homeowner's own number as callerId."""
    tracking = to_e164(form.get("To"))
    homeowner = to_e164(form.get("From"))
    call_sid = form.get("CallSid", "")

    try:
        target = await ingest.resolve_target(tracking)
        await ingest.record_contact(
            target=target,
            homeowner_e164=homeowner,
            kind="call",
            occurred_at=datetime.now(UTC),
            provider_event_id=call_sid,
            provider=PROVIDER,
        )
    except ingest.UnknownTrackingNumber as exc:
        # Not ours, or no campaign to credit: the caller hears "not in service".
        log.error("unattributed inbound call to %s: %s", tracking, exc)
        return _twiml("<Say>Sorry, this number is not in service.</Say><Hangup/>")

    settings = get_settings()

    # consent notice: plays to the homeowner before the bridge, only when recording
    announce = (
        f"<Say>{escape(settings.recording_announcement)}</Say>"
        if target.record_calls and settings.recording_announcement
        else ""
    )
    recording = (
        f' record="record-from-answer-dual"'
        f' recordingStatusCallback="{webhook_urls.webhook_url(webhook_urls.RECORDING)}"'
        f' recordingStatusCallbackEvent="completed"'
        if target.record_calls
        else ""
    )
    # whisper plays only to the client, on <Number>
    whisper = (
        f' url="{webhook_urls.webhook_url(webhook_urls.WHISPER)}?number_id={target.tracking_number_id}"'
        if target.whisper_message
        else ""
    )
    return _twiml(
        f"{announce}"
        f'<Dial callerId="{escape(homeowner)}" answerOnBridge="true" timeout="25"'
        f"{recording}"
        f' action="{webhook_urls.webhook_url(webhook_urls.VOICE_STATUS)}">'
        f"<Number{whisper}>{escape(target.destination_e164)}</Number>"
        f"</Dial>"
    )


@router.post(webhook_urls.WHISPER)
async def twilio_whisper(request: Request, form: dict[str, str] = Depends(twilio_form)) -> Response:
    """Played to the client on pickup; the homeowner never hears it."""
    number_id = request.query_params.get("number_id", "")
    message = await ingest.whisper_for_number(number_id)
    if not message:
        return _twiml()
    return _twiml(f"<Say>{escape(message)}</Say>")


@router.post(webhook_urls.VOICE_STATUS)
async def twilio_voice_status(form: dict[str, str] = Depends(twilio_form)) -> Response:
    """Call finished -- attach duration and whether the client actually answered."""
    call_sid = form.get("CallSid", "")
    status = form.get("DialCallStatus") or form.get("CallStatus") or ""
    duration = form.get("DialCallDuration") or form.get("CallDuration")

    try:
        target = await ingest.resolve_target(to_e164(form.get("To")))
        await ingest.record_contact(
            target=target,
            homeowner_e164=to_e164(form.get("From")),
            kind="call",
            occurred_at=datetime.now(UTC),
            provider_event_id=call_sid,
            provider=PROVIDER,
            duration_seconds=_parse_int(duration),
            was_answered=(status == "completed"),
        )
    except ingest.UnknownTrackingNumber as exc:
        log.error("status callback for unattributed call %s: %s", call_sid, exc)

    return _twiml()


@router.post(webhook_urls.RECORDING)
async def twilio_recording(
    background: BackgroundTasks, form: dict[str, str] = Depends(twilio_form)
) -> Response:
    """Recording is ready -- attach its URL to the call we already logged, then start its transcript."""
    call_sid = form.get("CallSid", "")
    recording_url = form.get("RecordingUrl")
    duration = form.get("RecordingDuration")
    if not (call_sid and recording_url):
        return _twiml()

    # recording callbacks carry no To/From: look the call up by CallSid
    attached = await ingest.attach_recording(
        provider=PROVIDER,
        provider_event_id=call_sid,
        recording_url=recording_url,
        duration_seconds=_parse_int(duration),
    )
    if attached:
        contact_id, tenant_id = attached
        try:
            queued = await transcription.start_transcript(background, tenant_id, contact_id)
        except transcription.NotStarted as exc:
            log.info("recording saved, transcript not started: %s", exc)
            queued = False
        if not queued:   # a queued transcript job saves the audio itself
            background.add_task(recording_store.save_when_ready, tenant_id, contact_id, recording_url)
    return _twiml()


@router.post(webhook_urls.SMS)
async def twilio_sms(form: dict[str, str] = Depends(twilio_form)) -> Response:
    """Store the message, then relay it to the client with the homeowner's number in the text."""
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
            occurred_at=datetime.now(UTC),
            provider_event_id=message_sid,
            provider=PROVIDER,
            body=body,
        )
    except ingest.UnknownTrackingNumber as exc:
        log.error("unattributed inbound sms to %s: %s", tracking, exc)
        return _twiml()

    if not target.forward_sms:
        return _twiml()

    await send_sms(
        from_e164=tracking,
        to_e164=target.destination_e164,
        body=f"New campaign lead from {homeowner}:\n\n{body}\n\n"
             f"Reply directly to {homeowner}.",
    )
    return _twiml()
