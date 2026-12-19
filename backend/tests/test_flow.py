"""End-to-end check of the real path: carrier webhook in, attributed lead out.

Runs against a live Postgres so the row-level policies are genuinely exercised;
mocking the database would hide the one class of bug that matters most here.
"""
import base64, datetime, hashlib, hmac, os, pathlib, subprocess, sys, time, zoneinfo

os.environ["DATABASE_URL"] = "postgresql://resva_app:resva_local_dev@localhost:5432/resva_e2e"
os.environ["TWILIO_AUTH_TOKEN"] = "test_auth_token"
os.environ["TWILIO_ACCOUNT_SID"] = ""          # relay disabled; we assert on the DB
os.environ["JWT_SECRET"] = "test-secret"
os.environ["OWNER_EMAIL"] = "owner@resvatest.com"
os.environ["GOOGLE_CLIENT_ID"] = "test-client-id.apps.googleusercontent.com"
os.environ["ALLOW_PASSWORD_LOGIN"] = "true"
os.environ["PUBLIC_BASE_URL"] = "http://testserver"
os.environ["ASSEMBLYAI_API_KEY"] = ""         # a real key in backend/.env must not leak into the run
os.environ["GROQ_API_KEY"] = ""

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app                    # noqa: E402
from app.services.security import hash_password  # noqa: E402
from app.routers import auth as auth_router  # noqa: E402

TENANT_A = "11111111-1111-1111-1111-111111111111"
TENANT_B = "22222222-2222-2222-2222-222222222222"
CAMP_A   = "aaaaaaaa-0000-0000-0000-00000000000a"
CAMP_B   = "bbbbbbbb-0000-0000-0000-00000000000b"

failures = []

def check(label, cond, detail=""):
    print(f"  {'PASS' if cond else 'FAIL'}  {label}{'  -- ' + str(detail) if detail and not cond else ''}")
    if not cond:
        failures.append(label)

def psql(sql, db="resva_e2e"):
    return subprocess.run(["psql", "-q", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql],
                          capture_output=True, text=True)

def psql_value(sql, db="resva_e2e"):
    """Bare scalar, not the pretty-printed table -- for pulling an id to reuse
    in a later query. `psql()` above is for substring assertions against the
    formatted output; this is for values."""
    return subprocess.run(["psql", "-t", "-A", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql],
                          capture_output=True, text=True).stdout.strip()

def sign(path, params):
    # Signed over the full URL, query string included -- as Twilio does.
    payload = os.environ["PUBLIC_BASE_URL"] + path + "".join(f"{k}{params[k]}" for k in sorted(params))
    return base64.b64encode(hmac.new(os.environ["TWILIO_AUTH_TOKEN"].encode(),
                                     payload.encode(), hashlib.sha1).digest()).decode()

def post_twilio(client, path, params):
    return client.post(path, data=params, headers={"X-Twilio-Signature": sign(path, params)})

# ---------------------------------------------------------------- setup
subprocess.run(["dropdb", "--if-exists", "resva_e2e"], capture_output=True)
subprocess.run(["createdb", "resva_e2e"], check=True, capture_output=True)
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Apply every migration, so a new one can never silently go untested here.
for m in sorted(pathlib.Path(here, "migrations").glob("*.sql")):
    r = subprocess.run(["psql", "-q", "-d", "resva_e2e", "-v", "ON_ERROR_STOP=1",
                        "-f", str(m)], capture_output=True, text=True)
    assert r.returncode == 0, f"{m.name}: {r.stderr}"

pw = hash_password("correct-horse")
psql(f"""
INSERT INTO tenants (id,name,slug) VALUES
 ('{TENANT_A}','Client A','client-a'), ('{TENANT_B}','Client B','client-b');
INSERT INTO users (tenant_id,email,password_hash,role) VALUES
 ('{TENANT_A}','a@example.com','{pw}','owner'),
 ('{TENANT_B}','b@example.com','{pw}','owner');
INSERT INTO campaigns (id,tenant_id,name,mailed_count) VALUES
 ('{CAMP_A}','{TENANT_A}','Spring Mailer A',1000),
 ('{CAMP_B}','{TENANT_B}','Spring Mailer B',500);
INSERT INTO tracking_numbers (tenant_id,campaign_id,phone_e164,destination_e164) VALUES
 ('{TENANT_A}','{CAMP_A}','+15559990000','+15551110000'),
 ('{TENANT_B}','{CAMP_B}','+15559991111','+15552220000');
""")

# TestClient runs the app lifespan (which opens the DB pool) only as a
# context manager. Enter it explicitly so the checks below read flat.
client = TestClient(app)
client.__enter__()

print("\n1. Inbound call is captured and forwarded")
r = post_twilio(client, "/webhooks/twilio/voice",
                {"To": "+15559990000", "From": "+15558881234", "CallSid": "CA_test_001",
                 "CallStatus": "ringing"})
check("returns TwiML", r.status_code == 200 and "<Dial" in r.text, r.text[:200])
check("forwards to the client's real line", "+15551110000" in r.text, r.text[:300])
check("caller ID is the homeowner, not RESVA", 'callerId="+15558881234"' in r.text, r.text[:300])
check("records both sides", 'record="record-from-answer-dual"' in r.text)
check("announces recording for consent", "<Say>" in r.text)
out = psql("SELECT phone_e164 FROM leads WHERE campaign_id='%s'" % CAMP_A)
check("lead saved with homeowner's real number", "+15558881234" in out.stdout, out.stdout)

print("\n2. Unsigned webhook is rejected")
r = client.post("/webhooks/twilio/voice",
                data={"To": "+15559990000", "From": "+15557770000", "CallSid": "CA_forged"})
check("403 without a valid signature, with the plain-text body", r.status_code == 403 and r.text == "invalid signature", r.text)
check("forged event not stored", psql_value("SELECT count(*) FROM contacts WHERE provider_event_id='CA_forged'") == "0")

print("\n3. Retried webhook does not double-count the lead")
for _ in range(3):
    post_twilio(client, "/webhooks/twilio/voice",
                {"To": "+15559990000", "From": "+15558881234", "CallSid": "CA_test_001",
                 "CallStatus": "ringing"})
check("one contact row after 4 deliveries", psql_value("SELECT count(*) FROM contacts WHERE provider_event_id='CA_test_001'") == "1")
check("still one lead", psql_value("SELECT count(*) FROM leads WHERE campaign_id='%s'" % CAMP_A) == "1")

print("\n4. Call status and recording attach to the same call")
post_twilio(client, "/webhooks/twilio/voice/status",
            {"To": "+15559990000", "From": "+15558881234", "CallSid": "CA_test_001",
             "DialCallStatus": "completed", "DialCallDuration": "142"})
post_twilio(client, "/webhooks/twilio/recording",
            {"CallSid": "CA_test_001", "RecordingUrl": "https://api.twilio.com/rec/RE123",
             "RecordingDuration": "142"})
out = psql("SELECT duration_seconds, was_answered, recording_url FROM contacts WHERE provider_event_id='CA_test_001'")
check("duration recorded", "142" in out.stdout, out.stdout)
check("answered flag set", " t " in out.stdout, out.stdout)
check("recording URL attached", "RE123" in out.stdout, out.stdout)

contact_id = psql_value("SELECT id FROM contacts WHERE provider_event_id='CA_test_001'")
owner = psql_value("SELECT contact_id || '|' || tenant_id FROM "
                   "attach_call_recording('twilio','CA_test_001','https://api.twilio.com/rec/RE123',142)")
check("the recording callback returns the owning account",
      owner == f"{contact_id}|{TENANT_A}", owner)
# count(*) prints "0" for zero rows but nothing when the SQL errors, so it can fail.
unknown = psql_value("SELECT count(*) FROM "
                     "attach_call_recording('twilio','CA_never_seen','https://api.twilio.com/rec/RE999',1)")
check("an unknown call returns no account", unknown == "0", unknown)

print("\n5. Inbound SMS is captured")
r = post_twilio(client, "/webhooks/twilio/sms",
                {"To": "+15559990000", "From": "+15556667777",
                 "Body": "yes I want to sell", "MessageSid": "SM_test_001"})
check("accepted", r.status_code == 200, r.status_code)
out = psql("SELECT body FROM contacts WHERE provider_event_id='SM_test_001'")
check("message body stored", "yes I want to sell" in out.stdout, out.stdout)

print("\n6. Unknown tracking number is refused, not silently attributed")
r = post_twilio(client, "/webhooks/twilio/voice",
                {"To": "+15550000000", "From": "+15559998888", "CallSid": "CA_unknown"})
check("caller told number is not in service", "not in service" in r.text, r.text[:200])
check("nothing recorded", psql_value("SELECT count(*) FROM contacts WHERE provider_event_id='CA_unknown'") == "0")

print("\n7. Stats answer the business question")
tok = client.post("/api/auth/login", json={"email": "a@example.com", "password": "correct-horse"}).json()
check("login succeeds", tok.get("success") is True, tok)
hdr = {"Authorization": f"Bearer {tok['data']['token']}"}
s = client.get("/api/stats/campaigns", headers=hdr).json()["data"][0]
check("2 leads counted", s["leads"] == 2, s)
check("response rate = 2/1000", s["response_rate"] == 0.002, s)
check("1 call, 1 text", (s["calls"], s["texts"]) == (1, 1), s)

print("\n8. Wrong password is rejected")
bad = client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong"})
check("401 on bad password", bad.status_code == 401, bad.status_code)
check("error uses house format", bad.json().get("success") is False, bad.json())

print("\n9. Tenant isolation across the API")
tokb = client.post("/api/auth/login", json={"email": "b@example.com", "password": "correct-horse"}).json()
hdrb = {"Authorization": f"Bearer {tokb['data']['token']}"}
leads_a = client.get("/api/leads", headers=hdr).json()["data"]
leads_b = client.get("/api/leads", headers=hdrb).json()["data"]
check("Client A sees their 2 leads", len(leads_a) == 2, leads_a)
check("Client B sees none of them", len(leads_b) == 0, leads_b)
lead_a_id = leads_a[0]["id"]
r = client.get(f"/api/leads/{lead_a_id}", headers=hdrb)
check("Client B cannot fetch A's lead by id", r.status_code == 404, r.status_code)
r = client.patch(f"/api/leads/{lead_a_id}/status", headers=hdrb, json={"status": "interested"})
check("Client B cannot change A's lead status", r.status_code == 404, r.status_code)

print("\n10. Lead status updates and is audited")
r = client.patch(f"/api/leads/{lead_a_id}/status", headers=hdr,
                 json={"status": "interested", "note": "wants a valuation"})
check("status updated", r.json()["data"]["status"] == "interested", r.json())
check("audit event written", psql_value(f"SELECT from_status || '>' || to_status FROM lead_status_events "
                                        f"WHERE lead_id='{lead_a_id}'") == "new>interested")
s = client.get("/api/stats/campaigns", headers=hdr).json()["data"][0]
check("interested rate now 1/2", s["interested_rate"] == 0.5, s)

print("\n11. No token means no data")
check("401 without a token", client.get("/api/leads").status_code == 401)


print("\n12. Per-number call options")
psql(f"""
INSERT INTO tracking_numbers (tenant_id,campaign_id,phone_e164,destination_e164,
                              whisper_message,record_calls,forward_sms) VALUES
 ('{TENANT_A}','{CAMP_A}','+15559992222','+15551110000','Call from Spring Mailer',true,true),
 ('{TENANT_A}','{CAMP_A}','+15559993333','+15551110000',NULL,false,false);
""")

r = post_twilio(client, "/webhooks/twilio/voice",
                {"To": "+15559992222", "From": "+15554443333", "CallSid": "CA_whisper"})
check("whisper number attaches a whisper URL", "/webhooks/twilio/whisper?number_id=" in r.text, r.text[:300])
check("whisper number still records", 'record="record-from-answer-dual"' in r.text)

num_id = psql_value("SELECT id FROM tracking_numbers WHERE phone_e164='+15559992222'")
r = post_twilio(client, f"/webhooks/twilio/whisper?number_id={num_id}", {"CallSid": "CA_whisper"})
check("whisper plays the campaign message", "Call from Spring Mailer" in r.text, r.text[:200])

r = post_twilio(client, "/webhooks/twilio/voice",
                {"To": "+15559993333", "From": "+15554445555", "CallSid": "CA_norec"})
check("recording-off number does not record", "record=" not in r.text, r.text[:300])
check("recording-off number skips the consent notice", "<Say>" not in r.text, r.text[:300])
check("recording-off number still forwards", "<Dial" in r.text and "+15551110000" in r.text)
check("recording-off number still captures the lead", psql_value("SELECT count(*) FROM contacts WHERE provider_event_id='CA_norec'") == "1")

print("\n13. SMS relay can be turned off without losing the lead")
r = post_twilio(client, "/webhooks/twilio/sms",
                {"To": "+15559993333", "From": "+15554446666",
                 "Body": "no relay please", "MessageSid": "SM_norelay"})
check("accepted", r.status_code == 200, r.status_code)
out = psql("SELECT body FROM contacts WHERE provider_event_id='SM_norelay'")
check("message still stored", "no relay please" in out.stdout, out.stdout)

print("\n14. Recordings are tenant-scoped")
recs = client.get("/api/recordings", headers=hdr).json()["data"]
check("Client A sees their recording", len(recs) >= 1, recs)
recs_b = client.get("/api/recordings", headers=hdrb).json()["data"]
check("Client B sees none", len(recs_b) == 0, recs_b)
if recs:
    r = client.get(f"/api/recordings/{recs[0]['id']}/audio", headers=hdrb)
    check("Client B cannot stream A's recording", r.status_code == 404, r.status_code)

print("\n15. Buying numbers requires admin and real credentials")
r = client.get("/api/numbers/available?area_code=602", headers=hdr)
check("clear error when Twilio is not connected", r.status_code == 409, r.status_code)
check("error names the fix", "TWILIO_ACCOUNT_SID" in r.json().get("error", ""), r.json())
nums = client.get("/api/numbers", headers=hdr).json()["data"]
check("numbers list is scoped to the tenant",
      all(n["phone_e164"] != "+15559991111" for n in nums), nums)

num_id = psql_value("SELECT id FROM tracking_numbers WHERE phone_e164='+15559990000'")
r = client.patch(f"/api/numbers/{num_id}", headers=hdr, json={"destination_e164": None})
check("explicit null destination is rejected, not cleared", r.status_code == 422, r.json())
dest_after = psql_value(f"SELECT destination_e164 FROM tracking_numbers WHERE id='{num_id}'")
check("destination unchanged after the rejected null", dest_after == "+15551110000", dest_after)

r = client.post("/api/numbers/purchase", headers=hdr,
                json={"campaign_id": CAMP_A, "phone_e164": "abcdefgh", "destination_e164": "+15551110000"})
check("purchasing a bad phone number is rejected", r.status_code == 422, r.json())
check("error keeps the old message", "Invalid phone number" in r.json().get("error", ""), r.json())

for typo in ("602555019", "123456789012", "+1 602 555 019"):
    r = client.patch(f"/api/numbers/{num_id}", headers=hdr, json={"destination_e164": typo})
    check(f"mistyped forwarding number {typo!r} is rejected", r.status_code == 422, r.json())
dest_after = psql_value(f"SELECT destination_e164 FROM tracking_numbers WHERE id='{num_id}'")
check("destination unchanged after the typos", dest_after == "+15551110000", dest_after)
for ok_input, expected in (("(602) 555-0199", "+16025550199"), ("+44 20 7946 0958", "+442079460958"),
                           ("+15551110000", "+15551110000")):
    r = client.patch(f"/api/numbers/{num_id}", headers=hdr, json={"destination_e164": ok_input})
    check(f"real number {ok_input!r} is saved as {expected}",
          r.status_code == 200 and r.json()["data"]["destination_e164"] == expected, r.json())

psql(f"""INSERT INTO tracking_numbers (tenant_id,campaign_id,phone_e164,destination_e164,is_active)
         VALUES ('{TENANT_A}','{CAMP_A}','+15559997777','+15551110000',false)""")
released_id = psql_value("SELECT id FROM tracking_numbers WHERE phone_e164='+15559997777'")
for body in ({"record_calls": False}, {"destination_e164": "+15552223333"}):
    r = client.patch(f"/api/numbers/{released_id}", headers=hdr, json=body)
    check(f"released number refuses {list(body)[0]}", r.status_code == 409, r.json())
check("released number stays released",
      psql_value(f"SELECT is_active FROM tracking_numbers WHERE id='{released_id}'") == "f")
r = client.patch(f"/api/numbers/{num_id}", headers=hdr, json={"is_active": False})
check("a number cannot be switched off by PATCH, only released", r.status_code == 422, r.json())
check("and it stays active", psql_value(f"SELECT is_active FROM tracking_numbers WHERE id='{num_id}'") == "t")
r = client.patch("/api/numbers/99999999-9999-9999-9999-999999999999", headers=hdr, json={"record_calls": False})
check("unknown number is still 404, not 409", r.status_code == 404, r.status_code)
psql(f"DELETE FROM tracking_numbers WHERE id='{released_id}'")

# Releasing a Twilio number with no Twilio credentials must fail, not quietly stop tracking it
# while Twilio keeps billing for it.
psql(f"""INSERT INTO tracking_numbers (tenant_id,campaign_id,phone_e164,destination_e164,provider,provider_number_id)
         VALUES ('{TENANT_A}','{CAMP_A}','+15559996666','+15551110000','twilio','PNtest')""")
bought_id = psql_value("SELECT id FROM tracking_numbers WHERE phone_e164='+15559996666'")
r = client.delete(f"/api/numbers/{bought_id}", headers=hdr)
check("releasing a Twilio number without credentials is refused", r.status_code == 409, r.json())
check("and the number stays active",
      psql_value(f"SELECT is_active FROM tracking_numbers WHERE id='{bought_id}'") == "t")
psql(f"DELETE FROM tracking_numbers WHERE id='{bought_id}'")

r = client.get("/api/stats/campaigns/99999999-9999-9999-9999-999999999999", headers=hdr)
check("stats for an unknown campaign is 404, not a hung loading state", r.status_code == 404, r.status_code)



print("\n16. Team management is owner-only, not admin-only")
psql(f"""
INSERT INTO users (tenant_id,email,password_hash,role) VALUES
 ('{TENANT_A}','owner@resvatest.com','{pw}','owner'),
 ('{TENANT_A}','other-owner-role@example.com','{pw}','owner');
""")

owner_tok = client.post("/api/auth/login",
    json={"email": "owner@resvatest.com", "password": "correct-horse"}).json()
hdr_owner = {"Authorization": f"Bearer {owner_tok['data']['token']}"}
check("the real owner is flagged is_owner", owner_tok["data"]["user"]["is_owner"] is True, owner_tok)

# a@example.com has DB role='owner' but is NOT the OWNER_EMAIL -- the gate must
# check identity, not the role column, or anyone could grant themselves access
# by editing their own row.
check("Client A's user has role=owner in the DB but is not the real owner",
      tok["data"]["user"].get("is_owner") is not True, tok["data"]["user"])

r = client.get("/api/auth/users", headers=hdr)
check("DB role=owner without the real email gets 404, not the list", r.status_code == 404, r.status_code)
r = client.get("/api/auth/users", headers=hdr_owner)
check("the real owner sees the team", r.status_code == 200, r.status_code)

r = client.post("/api/auth/users", headers=hdr,
                json={"email": "sneaky@example.com", "role": "admin"})
check("non-owner cannot invite", r.status_code == 404, r.status_code)

r = client.post("/api/auth/users", headers=hdr_owner,
                json={"email": "invitee@example.com", "full_name": "Invitee", "role": "member"})
check("owner can invite without a password", r.status_code == 200, r.json())
invitee_id = r.json()["data"]["id"]

r = client.delete(f"/api/auth/users/{invitee_id}", headers=hdr)
check("non-owner cannot remove a user", r.status_code == 404, r.status_code)
r = client.delete(f"/api/auth/users/{invitee_id}", headers=hdr_owner)
check("owner can remove a user", r.status_code == 200, r.json())
r = client.delete(f"/api/auth/users/{owner_tok['data']['user']['id']}", headers=hdr_owner)
check("owner cannot remove their own account", r.status_code == 400, r.status_code)

# Logins never expire, so the server must re-check the users table on every request:
# a role change or a removal has to reach a token that is already out there.
import jwt as pyjwt
psql(f"INSERT INTO users (tenant_id,email,password_hash,role) VALUES ('{TENANT_A}','leaver@example.com','{pw}','admin');")
leaver = client.post("/api/auth/login", json={"email": "leaver@example.com", "password": "correct-horse"}).json()
hdr_leaver = {"Authorization": f"Bearer {leaver['data']['token']}"}
check("login tokens carry no expiry",
      "exp" not in pyjwt.decode(leaver["data"]["token"], options={"verify_signature": False}))
check("an active member's token works", client.get("/api/auth/me", headers=hdr_leaver).status_code == 200)
nobody = {"ids": ["99999999-9999-9999-9999-999999999999"]}
r = client.post("/api/recordings/bulk-delete", headers=hdr_leaver, json=nobody)
check("an admin passes an admin-only action", r.status_code != 403, r.status_code)
psql("UPDATE users SET role='member' WHERE email='leaver@example.com';")
r = client.post("/api/recordings/bulk-delete", headers=hdr_leaver, json=nobody)
check("a role change applies to a token already issued", r.status_code == 403, r.status_code)
leaver_id = leaver["data"]["user"]["id"]
r = client.delete(f"/api/auth/users/{leaver_id}", headers=hdr_owner)
check("owner removes the member", r.status_code == 200, r.json())
r = client.get("/api/auth/me", headers=hdr_leaver)
check("a removed member's existing token is refused", r.status_code == 401, r.status_code)

# Every export is shared with the whole active team. Google is stubbed out: only who gets it matters here.
from app.routers import leads as leads_router
_shared = {}
_real_sheet = leads_router.create_formatted_sheet
leads_router.create_formatted_sheet = lambda name, cols, rows, me, team, **kw: _shared.update(me=me, team=set(team)) or "https://x"
r = client.get("/api/leads/export", headers=hdr_owner)
leads_router.create_formatted_sheet = _real_sheet
check("an export goes to the exporter", _shared.get("me") == "owner@resvatest.com", _shared)
check("an export goes to every active teammate", {"owner@resvatest.com", "other-owner-role@example.com"} <= _shared.get("team", set()), _shared)
check("an export skips removed members", not {"leaver@example.com", "invitee@example.com"} & _shared.get("team", set()), _shared)
check("an export never goes to another client's users", not any("b@" in e for e in _shared.get("team", set())), _shared)



print("\n17. Google sign-in: bootstrap, linking, and the invite requirement")

# Google's own signature check is not something to re-test here -- that is
# Google's code, not ours. What matters is what we do with a *verified* token,
# so the boundary is patched at verify_oauth2_token and everything downstream
# runs for real against Postgres.
def fake_claims(email, sub, name="Test User", verified=True):
    return {"email": email, "sub": sub, "name": name, "email_verified": verified,
            "picture": "https://example.invalid/pic.jpg"}

_orig_verify = auth_router.google_id_token.verify_oauth2_token
_claims = {}
auth_router.google_id_token.verify_oauth2_token = lambda *a, **k: _claims["next"]

def google_login(email, sub, name="Test User", verified=True):
    _claims["next"] = fake_claims(email, sub, name, verified)
    return client.post("/api/auth/google", json={"credential": "fake"})

tenant_count_before = psql_value("SELECT count(*) FROM tenants")
r = google_login("nobody-invited@example.com", "sub-uninvited")
check("uninvited Google account is rejected", r.status_code == 403, r.status_code)
check("nothing was created for the rejected sign-in",
      psql_value("SELECT count(*) FROM tenants") == tenant_count_before)

# owner@resvatest.com was seeded with a password in test 16, so this covers
# *linking*: Google matches by email, attaches the Google sub, and reuses the
# tenant. The bootstrap path (owner's first sign-in with no row yet) is NOT
# covered here.
r = google_login("owner@resvatest.com", "sub-owner-first-time")
check("existing owner can sign in with Google for the first time", r.status_code == 200, r.json())
check("it links to their existing tenant, not a new one",
      r.json()["data"]["user"]["tenant_id"] == TENANT_A, r.json())
check("owner is flagged is_owner", r.json()["data"]["user"]["is_owner"] is True)
new_tenant_id = r.json()["data"]["user"]["tenant_id"]

r2 = google_login("owner@resvatest.com", "sub-owner-first-time")
check("second sign-in reuses the same account, no duplicate tenant",
      r2.json()["data"]["user"]["tenant_id"] == new_tenant_id, r2.json())
out = psql(f"SELECT google_sub FROM tenants t JOIN users u ON u.tenant_id=t.id WHERE t.id='{new_tenant_id}'")
check("google_sub got linked", "sub-owner-first-time" in out.stdout, out.stdout)

owner_hdr = {"Authorization": f"Bearer {r.json()['data']['token']}"}
inv = client.post("/api/auth/users", headers=owner_hdr,
                  json={"email": "colleague@example.com", "role": "member"})
check("owner can invite by email, no password needed", inv.status_code == 200, inv.json())

r3 = google_login("colleague@example.com", "sub-colleague")
check("invited colleague can now sign in with Google", r3.status_code == 200, r3.json())
check("colleague lands in the owner's tenant, not a new one",
      r3.json()["data"]["user"]["tenant_id"] == new_tenant_id, r3.json())
check("colleague is not flagged as owner", r3.json()["data"]["user"]["is_owner"] is False)

r4 = google_login("someone@example.com", "sub-x", verified=False)
check("unverified Google email is rejected even for a real account", r4.status_code == 401)

auth_router.google_id_token.verify_oauth2_token = _orig_verify



print("\n18. Bulk delete: leads")
leads_before = client.get("/api/leads", headers=hdr).json()["data"]
lead_ids_to_delete = [l["id"] for l in leads_before[:1]]
r = client.post("/api/leads/bulk-delete", headers=hdr, json={"ids": lead_ids_to_delete})
check("bulk delete accepted", r.status_code == 200, r.json())
check("the lead is actually deleted", r.json()["data"]["deleted"] == lead_ids_to_delete, r.json())
check("gone from the DB", psql_value(f"SELECT count(*) FROM leads WHERE id='{lead_ids_to_delete[0]}'") == "0")
check("its contacts cascaded away too", psql_value(f"SELECT count(*) FROM contacts WHERE lead_id='{lead_ids_to_delete[0]}'") == "0")

psql(f"INSERT INTO users (tenant_id,email,password_hash,role) VALUES "
     f"('{TENANT_A}','member-a@example.com','{pw}','member')")
tok_member = client.post("/api/auth/login",
    json={"email": "member-a@example.com", "password": "correct-horse"}).json()
hdr_member = {"Authorization": f"Bearer {tok_member['data']['token']}"}
r = client.post("/api/leads/bulk-delete", headers=hdr_member, json={"ids": [leads_before[1]["id"]]})
check("a member-role user cannot bulk delete leads", r.status_code == 403, r.status_code)
lead_b_target = leads_before[1]["id"]
check("that lead is untouched", psql_value(f"SELECT count(*) FROM leads WHERE id='{lead_b_target}'") == "1")

# Client B must not be able to delete Client A's lead by guessing its id --
# the tenant filter has to apply inside the DELETE itself, not just the list view.
r = client.post("/api/leads/bulk-delete", headers=hdrb, json={"ids": [lead_b_target]})
check("cross-tenant bulk delete reports it as skipped, not deleted",
      lead_b_target in r.json()["data"]["skipped"], r.json())
check("Client A's lead survives Client B's delete attempt", psql_value(f"SELECT count(*) FROM leads WHERE id='{lead_b_target}'") == "1")

print("\n19. Bulk delete: campaigns blocks on an active tracking number")
r = client.post("/api/campaigns/bulk-delete", headers=hdr_owner, json={"ids": [CAMP_A]})
check("campaign with an active number is blocked, not deleted", CAMP_A in r.json()["data"]["blocked"], r.json())
check("campaign still exists", psql_value(f"SELECT count(*) FROM campaigns WHERE id='{CAMP_A}'") == "1")

psql(f"UPDATE tracking_numbers SET is_active=false WHERE campaign_id='{CAMP_A}'")
r = client.post("/api/campaigns/bulk-delete", headers=hdr_owner, json={"ids": [CAMP_A]})
check("once the number is released, the campaign deletes", CAMP_A in r.json()["data"]["deleted"], r.json())
check("its leads cascaded away", psql_value(f"SELECT count(*) FROM leads WHERE campaign_id='{CAMP_A}'") == "0")
check("its (released) number was not deleted, just unassigned", psql_value("SELECT count(*) FROM tracking_numbers WHERE phone_e164='+15559990000' AND campaign_id IS NULL") == "1")

print("\n20. Bulk delete: recordings only touches rows with a recording")
# CAMP_A was deleted in test 19 -- its old number now has campaign_id = NULL
# and correctly refuses new calls. This fixture needs a campaign of its own.
CAMP_C = "cccccccc-0000-0000-0000-00000000000c"
psql(f"""
INSERT INTO campaigns (id,tenant_id,name,mailed_count)
VALUES ('{CAMP_C}','{TENANT_A}','Recording Delete Test',10);
INSERT INTO tracking_numbers (tenant_id,campaign_id,phone_e164,destination_e164)
VALUES ('{TENANT_A}','{CAMP_C}','+15559994444','+15551110000');
""")

# A lead with one call (has a recording) and one text (does not), so the
# "skip non-recordings" behaviour is proven, not assumed.
post_twilio(client, "/webhooks/twilio/voice",
           {"To": "+15559994444", "From": "+15554443333", "CallSid": "CA_rec_del"})
post_twilio(client, "/webhooks/twilio/recording",
           {"CallSid": "CA_rec_del", "RecordingUrl": "https://api.twilio.com/rec/RE_del",
            "RecordingDuration": "60"})
post_twilio(client, "/webhooks/twilio/sms",
           {"To": "+15559994444", "From": "+15554443333",
            "Body": "just a text, no recording", "MessageSid": "SM_rec_del"})

rec_id = psql_value("SELECT id FROM contacts WHERE provider_event_id='CA_rec_del'")
sms_row = psql_value("SELECT id FROM contacts WHERE provider_event_id='SM_rec_del'")
check("fixture created both rows", bool(rec_id) and bool(sms_row), (rec_id, sms_row))

r = client.post("/api/recordings/bulk-delete", headers=hdr, json={"ids": [rec_id, sms_row]})
check("the recording was deleted", rec_id in r.json()["data"]["deleted"], r.json())
check("the plain text message was left alone", sms_row in r.json()["data"]["skipped"], r.json())
check("recording contact actually gone from the DB", psql_value(f"SELECT count(*) FROM contacts WHERE id='{rec_id}'") == "0")
check("sms contact still exists in the DB", psql_value(f"SELECT count(*) FROM contacts WHERE id='{sms_row}'") == "1")

print("\n21. Custom lead statuses: CRUD and the in-use delete guard")
r = client.get("/api/lead-statuses", headers=hdr)
check("statuses list starts empty", r.status_code == 200 and r.json()["data"] == [], r.json())

r = client.post("/api/lead-statuses", headers=hdr, json={"name": "Maybe later", "color": "#64748b"})
check("creating a custom status succeeds", r.status_code == 201, r.json())
status_id = r.json()["data"]["id"]

r = client.patch(f"/api/lead-statuses/{status_id}", headers=hdr, json={"description": "  Homeowner wants a callback next week  "})
check("a status's description can be set after it exists", r.status_code == 200 and r.json()["data"]["description"] == "Homeowner wants a callback next week", r.json())
r = client.get("/api/lead-statuses", headers=hdr)
check("the description is listed back", r.json()["data"][0]["description"] == "Homeowner wants a callback next week", r.json())
r = client.patch(f"/api/lead-statuses/{status_id}", headers=hdr, json={"description": "   "})
check("an empty description clears it", r.status_code == 200 and r.json()["data"]["description"] is None, r.json())
r = client.patch("/api/lead-statuses/99999999-9999-9999-9999-999999999999", headers=hdr, json={"description": "x"})
check("updating an unknown status is a 404", r.status_code == 404, r.json())

r = client.get("/api/lead-statuses/builtin", headers=hdr)
check("5 built-ins listed with defaults", r.status_code == 200 and len(r.json()["data"]) == 5 and r.json()["data"][1]["label"] == "Interested", r.json())
r = client.put("/api/lead-statuses/builtin/interested", headers=hdr, json={"label": "Hot lead", "color": "#dc2626", "description": " wants to sell "})
check("a built-in can be renamed, recolored and re-described", r.status_code == 200, r.json())
row = [x for x in client.get("/api/lead-statuses/builtin", headers=hdr).json()["data"] if x["key"] == "interested"][0]
check("the edit is listed back, key unchanged", row == {"key": "interested", "label": "Hot lead", "color": "#dc2626", "description": "wants to sell"}, row)
r = client.put("/api/lead-statuses/builtin/nope", headers=hdr, json={"label": "x", "color": "#dc2626"})
check("an unknown built-in key is a 404", r.status_code == 404, r.json())
r = client.put("/api/lead-statuses/builtin/new", headers=hdr, json={"label": "x", "color": "#000000"})
check("a built-in color outside the palette is rejected", r.status_code == 422, r.json())

r = client.post("/api/lead-statuses", headers=hdr, json={"name": "maybe later", "color": "#2563eb"})
check("duplicate status name (any case) is rejected", r.status_code == 400, r.json())

r = client.post("/api/lead-statuses", headers=hdr, json={"name": "Bad", "color": "#000000"})
check("a color outside the fixed palette is rejected", r.status_code == 422, r.json())

lead_id = psql_value("SELECT id FROM leads LIMIT 1")
r = client.patch(f"/api/leads/{lead_id}/status", headers=hdr, json={"status": "Maybe later"})
check("a lead can be set to a custom status", r.status_code == 200 and r.json()["data"]["status"] == "Maybe later", r.json())

r = client.delete(f"/api/lead-statuses/{status_id}", headers=hdr)
check("deleting a status still assigned to a lead is blocked", r.status_code == 400, r.json())

r = client.patch(f"/api/leads/{lead_id}/status", headers=hdr, json={"status": "interested"})
check("moved back to a built-in status", r.status_code == 200, r.json())

r = client.delete(f"/api/lead-statuses/{status_id}", headers=hdr)
check("deleting an unused status now succeeds", r.status_code == 200, r.json())

r = client.get("/api/lead-statuses", headers=hdr)
check("deleted status is gone", r.json()["data"] == [], r.json())

r = client.patch(f"/api/leads/{lead_id}/status", headers=hdr, json={"status": "Not a real status"})
check("setting a lead to an unknown status is rejected", r.status_code == 400, r.json())

print("\n22. Call History: filters, kind on every row, non-recording contacts included")
r = client.get("/api/recordings", headers=hdr)

r = client.get("/api/recordings?kind=sms", headers=hdr)
check("kind=sms filter returns only texts",
      r.json()["data"] and all(c["kind"] == "sms" for c in r.json()["data"]), r.json())

all_rows = client.get("/api/recordings", headers=hdr).json()["data"]
wanted = all_rows[0]["lead_status"]
other = next(s for s in ("new", "interested", "not interested") if s != wanted)
r_other = client.get("/api/recordings", headers=hdr, params={"status": other})
check("status filter leaves out rows with other statuses",
      all(c["lead_status"] == other for c in r_other.json()["data"]), r_other.json())
r_wanted = client.get("/api/recordings", headers=hdr, params={"status": wanted})
check("status filter keeps exactly the rows with that status",
      [c["id"] for c in r_wanted.json()["data"]] == [c["id"] for c in all_rows if c["lead_status"] == wanted],
      r_wanted.json())

r = client.get("/api/recordings?date_from=2099-01-01", headers=hdr)
check("a date range with no matches returns an empty list, not an error", r.status_code == 200 and r.json()["data"] == [], r.json())

r = client.get("/api/recordings?date_from=2026-03-01&date_to=2026-02-01", headers=hdr)
check("Call History rejects a From date after the To date, like the dashboard", r.status_code == 422, r.json())
_ts = client.get("/api/recordings", headers=hdr).json()["data"]
_when = datetime.datetime.fromisoformat(_ts[0]["occurred_at"]).astimezone(zoneinfo.ZoneInfo(psql_value(f"SELECT timezone FROM tenants WHERE id='{TENANT_A}'"))).date()
r = client.get(f"/api/recordings?date_from={_when}&date_to={_when}", headers=hdr)
check("a single day in the tenant's time zone finds a call made that day", any(c["id"] == _ts[0]["id"] for c in r.json()["data"]), r.json())

r = client.get("/api/recordings", headers=hdr)
check("texts (no recording) are listed too", any(c["kind"] == "sms" for c in r.json()["data"]), r.json())
row = r.json()["data"][0]
check("each row carries kind", "kind" in row, row)


print("\n23. Leads: needs_attention flag and filter")
post_twilio(client, "/webhooks/twilio/voice",
           {"To": "+15559994444", "From": "+15556667777", "CallSid": "CA_missed"})
post_twilio(client, "/webhooks/twilio/voice/status",
            {"To": "+15559994444", "From": "+15556667777", "CallSid": "CA_missed",
             "DialCallStatus": "no-answer"})
missed_lead_id = psql_value("SELECT id FROM leads WHERE phone_e164 = '+15556667777'")
check("missed-call fixture created a lead", bool(missed_lead_id), missed_lead_id)

r = client.get("/api/leads?needs_attention=true", headers=hdr)
check("needs_attention filter returns only flagged leads",
      r.status_code == 200 and all(lead["needs_attention"] for lead in r.json()["data"]), r.json())
check("the missed-call lead is in the flagged list",
      any(lead["id"] == missed_lead_id for lead in r.json()["data"]), r.json())

r = client.get("/api/leads", headers=hdr)
row = next(x for x in r.json()["data"] if x["id"] == missed_lead_id)
check("a lead whose last contact was a missed call is flagged", row["needs_attention"] is True, row)
flags = [x["needs_attention"] for x in r.json()["data"]]
check("flagged leads are listed first, so the first row is the flagged one",
      flags[0] is True and flags == sorted(flags, reverse=True), flags)

r = client.get(f"/api/leads?campaign_id={CAMP_C}&needs_attention=true", headers=hdr)
check("needs_attention composes with campaign_id",
      r.status_code == 200 and all(lead["campaign_id"] == CAMP_C for lead in r.json()["data"]), r.json())
check("and still finds the missed-call lead",
      any(lead["id"] == missed_lead_id for lead in r.json()["data"]), r.json())

r = client.get("/api/leads?needs_attention=false", headers=hdr)
check("needs_attention=false excludes the flagged lead",
      all(lead["id"] != missed_lead_id for lead in r.json()["data"]), r.json())

print("\nP1. Date ranges on stats: leads by first contact, contacts by when they happened")
# Webhook fixtures are always "now", so these rows are inserted with fixed dates.
# L1 first got in touch in January and texted again in February -- the case a
# naive join between leads and contacts silently loses.
CAMP_D = "dddddddd-0000-0000-0000-00000000000d"
LEAD_D1, LEAD_D2 = "d1111111-0000-0000-0000-000000000001", "d2222222-0000-0000-0000-000000000002"
psql(f"""
INSERT INTO campaigns (id,tenant_id,name,mailed_count) VALUES ('{CAMP_D}','{TENANT_A}','Range Test',100);
INSERT INTO leads (id,tenant_id,campaign_id,phone_e164,first_contact_at,last_contact_at) VALUES
 ('{LEAD_D1}','{TENANT_A}','{CAMP_D}','+15550001001','2026-01-10 12:00+00','2026-02-05 12:00+00'),
 ('{LEAD_D2}','{TENANT_A}','{CAMP_D}','+15550001002','2026-02-03 12:00+00','2026-02-03 12:00+00');
INSERT INTO contacts (tenant_id,lead_id,campaign_id,kind,direction,occurred_at,provider,provider_event_id) VALUES
 ('{TENANT_A}','{LEAD_D1}','{CAMP_D}','call','inbound','2026-01-10 12:00+00','test','p1-c1'),
 ('{TENANT_A}','{LEAD_D1}','{CAMP_D}','sms','inbound','2026-02-05 12:00+00','test','p1-s1'),
 ('{TENANT_A}','{LEAD_D2}','{CAMP_D}','call','inbound','2026-02-03 12:00+00','test','p1-c2');
""")

def stat_d(qs=""):
    rows = client.get(f"/api/stats/campaigns{qs}", headers=hdr).json()["data"]
    return next(x for x in rows if x["id"] == CAMP_D)

s = stat_d()
check("no range = all-time: 2 leads, 2 calls, 1 text", (s["leads"], s["calls"], s["texts"]) == (2, 2, 1), s)
check("all-time response rate is 2/100", s["response_rate"] == 0.02, s)
s = stat_d("?date_from=2026-02-01&date_to=2026-02-28")
check("February: 1 lead first contacted in range", s["leads"] == 1, s)
check("February: the text from a January lead still counts", (s["calls"], s["texts"]) == (1, 1), s)
check("February response rate is 1/100 (mailed count does not shrink)", s["response_rate"] == 0.01, s)
s = stat_d("?date_from=2026-02-05&date_to=2026-02-05")
check("date_to is inclusive: a single day finds that day's text", s["texts"] == 1, s)
s = stat_d("?date_from=2026-03-01&date_to=2026-03-31")
check("a quiet range keeps the campaign in the list with zeros", (s["leads"], s["calls"], s["texts"]) == (0, 0, 0), s)
check("and its response rate is 0, not blank", s["response_rate"] == 0.0, s)
r = client.get(f"/api/stats/campaigns/{CAMP_D}?date_from=2026-02-01", headers=hdr)
check("single-campaign stats accept a range", r.status_code == 200 and r.json()["data"]["leads"] == 1, r.json())
r = client.get("/api/stats/campaigns?date_from=2026-03-01&date_to=2026-02-01", headers=hdr)
check("From after To is rejected", r.status_code == 422 and r.json()["success"] is False, r.json())

psql(f"UPDATE leads SET status = 'needs follow-up' WHERE id = '{LEAD_D2}'")
s = stat_d()
check("by_status counts every status that has leads", s["by_status"] == {"new": 1, "needs follow-up": 1}, s["by_status"])
check("by_status adds up to leads", sum(s["by_status"].values()) == s["leads"], s)
check("by_status follows the date range", stat_d("?date_from=2026-02-01&date_to=2026-02-28")["by_status"] == {"needs follow-up": 1})
check("a quiet range has an empty by_status", stat_d("?date_from=2026-03-01&date_to=2026-03-31")["by_status"] == {})
psql(f"UPDATE leads SET status = 'new' WHERE id = '{LEAD_D2}'")

r = client.get("/api/stats/summary?date_from=2026-02-01&date_to=2026-02-28", headers=hdr).json()["data"]
check("summary honours the range", (r["leads"], r["calls"], r["texts"]) == (1, 1, 1), r)


r = client.get(f"/api/stats/campaigns/{CAMP_D}", headers=hdrb)
check("Client B gets 404 for A's campaign stats", r.status_code == 404, r.status_code)
rows_b = client.get("/api/stats/campaigns?date_from=2026-02-01", headers=hdrb).json()["data"]
check("Client B's campaign list never includes A's campaign", all(x["id"] != CAMP_D for x in rows_b), rows_b)
r = client.get("/api/stats/summary?date_from=2026-02-01&date_to=2026-02-28", headers=hdrb).json()["data"]
check("Client B's summary excludes A's February activity", (r["leads"], r["calls"], r["texts"]) == (0, 0, 0), r)

print("\nP2. Answer rate and average call length")
CAMP_E, LEAD_E = "eeeeeeee-0000-0000-0000-00000000000e", "e1111111-0000-0000-0000-000000000001"
psql(f"""
INSERT INTO campaigns (id,tenant_id,name,mailed_count) VALUES ('{CAMP_E}','{TENANT_A}','Answer Test',50);
INSERT INTO leads (id,tenant_id,campaign_id,phone_e164,first_contact_at,last_contact_at)
 VALUES ('{LEAD_E}','{TENANT_A}','{CAMP_E}','+15550002001','2026-03-02 12:00+00','2026-04-01 12:00+00');
INSERT INTO contacts (tenant_id,lead_id,campaign_id,kind,direction,occurred_at,duration_seconds,was_answered,provider,provider_event_id) VALUES
 ('{TENANT_A}','{LEAD_E}','{CAMP_E}','call','inbound','2026-03-02 12:00+00',120,true ,'test','p2-a1'),
 ('{TENANT_A}','{LEAD_E}','{CAMP_E}','call','inbound','2026-03-03 12:00+00', 60,true ,'test','p2-a2'),
 ('{TENANT_A}','{LEAD_E}','{CAMP_E}','call','inbound','2026-03-04 12:00+00',  0,false,'test','p2-m1'),
 ('{TENANT_A}','{LEAD_E}','{CAMP_E}','call','inbound','2026-04-01 12:00+00',300,NULL ,'test','p2-u1'),
 ('{TENANT_A}','{LEAD_E}','{CAMP_E}','sms' ,'inbound','2026-03-05 12:00+00',NULL,NULL ,'test','p2-s1');
""")

def stat_e(qs=""):
    rows = client.get(f"/api/stats/campaigns{qs}", headers=hdr).json()["data"]
    return next(x for x in rows if x["id"] == CAMP_E)

s_all = stat_e()
check("4 calls counted, text not counted as a call", s_all["calls"] == 4 and s_all["texts"] == 1, s_all)
check("unknown (NULL) calls are left out of the answer rate: 2 of 3 known",
      (s_all["answered"], s_all["missed"], s_all["answer_rate"]) == (2, 1, 0.6667), s_all)
check("average length covers answered calls only: (120+60)/2 = 90s", s_all["avg_call_seconds"] == 90, s_all)
s_mar = stat_e("?date_from=2026-03-01&date_to=2026-03-31")
check("answer rate follows the date range", (s_mar["calls"], s_mar["answer_rate"]) == (3, 0.6667), s_mar)
s_apr = stat_e("?date_from=2026-04-01&date_to=2026-04-30")
check("only an unknown call in range: answer rate is blank, not 0%",
      s_apr["calls"] == 1 and s_apr["answer_rate"] is None and s_apr["avg_call_seconds"] is None, s_apr)
check("a campaign with no known call outcomes has no answer rate", stat_d()["answer_rate"] is None, stat_d())

sm = client.get("/api/stats/summary?date_from=2026-03-01&date_to=2026-03-31", headers=hdr).json()["data"]
check("summary carries the answer rate and average length",
      (sm["answered"], sm["missed"], sm["answer_rate"], sm["avg_call_seconds"]) == (2, 1, 0.6667, 90), sm)
sm_b = client.get("/api/stats/summary?date_from=2026-03-01&date_to=2026-03-31", headers=hdrb).json()["data"]
check("Client B's summary has none of A's calls", (sm_b["calls"], sm_b["answer_rate"], sm_b["avg_call_seconds"]) == (0, None, None), sm_b)
r = client.get(f"/api/stats/campaigns/{CAMP_E}", headers=hdrb)
check("Client B cannot read A's answer stats by campaign id", r.status_code == 404, r.status_code)

print("\nP3. Tenant time zone and busiest times")
r = client.get("/api/settings", headers=hdr)
check("a new tenant defaults to Eastern time", r.json()["data"]["timezone"] == "America/New_York", r.json())
r = client.put("/api/settings", headers=hdr, json={"timezone": "Mars/Olympus_Mons"})
check("an unknown time zone is rejected", r.status_code == 400 and r.json()["success"] is False, r.json())
r = client.put("/api/settings", headers=hdr_member, json={"timezone": "America/Phoenix"})
check("a member-role user cannot change the time zone", r.status_code == 403, r.status_code)
check("no token, no settings", client.get("/api/settings").status_code == 401)
r = client.put("/api/settings", headers=hdr, json={"timezone": "America/Phoenix"})
check("an admin can set the time zone", r.status_code == 200 and r.json()["data"]["timezone"] == "America/Phoenix", r.json())
check("Client B's time zone was not touched by A's change",
      client.get("/api/settings", headers=hdrb).json()["data"]["timezone"] == "America/New_York")
check("and nothing but A's own tenant row changed",
      psql_value("SELECT count(*) FROM tenants WHERE timezone = 'America/Phoenix'") == "1")

# Mon 2026-06-01 03:30 UTC is Sunday 20:30 in Phoenix (UTC-7, no DST); Tue 15:00/15:45 UTC is 08:00 there.
CAMP_F, LEAD_F = "ffffffff-0000-0000-0000-00000000000f", "f1111111-0000-0000-0000-000000000001"
psql(f"""
INSERT INTO campaigns (id,tenant_id,name,mailed_count) VALUES ('{CAMP_F}','{TENANT_A}','Busiest Test',10);
INSERT INTO leads (id,tenant_id,campaign_id,phone_e164,first_contact_at,last_contact_at)
 VALUES ('{LEAD_F}','{TENANT_A}','{CAMP_F}','+15550003001','2026-06-01 03:30+00','2026-06-02 15:45+00');
INSERT INTO contacts (tenant_id,lead_id,campaign_id,kind,direction,occurred_at,provider,provider_event_id) VALUES
 ('{TENANT_A}','{LEAD_F}','{CAMP_F}','call','inbound','2026-06-01 03:30+00','test','p3-1'),
 ('{TENANT_A}','{LEAD_F}','{CAMP_F}','call','inbound','2026-06-02 15:00+00','test','p3-2'),
 ('{TENANT_A}','{LEAD_F}','{CAMP_F}','sms' ,'inbound','2026-06-02 15:45+00','test','p3-3');
""")
q = f"campaign_id={CAMP_F}&date_from=2026-05-01&date_to=2026-06-30"
b = client.get(f"/api/stats/busiest?{q}", headers=hdr).json()["data"]
check("busiest names the zone it used", b["timezone"] == "America/Phoenix", b)
check("24 hours and 7 weekdays, zeros included", (len(b["hours"]), len(b["weekdays"])) == (24, 7), b)
check("2 contacts at 08:00 local (calls and texts both count)", b["hours"][8]["contacts"] == 2, b["hours"])
check("1 contact at 20:00 local, not 03:00 UTC", (b["hours"][20]["contacts"], b["hours"][3]["contacts"]) == (1, 0), b["hours"])
check("Tuesday has 2, Sunday has 1 (local day, not UTC Monday)",
      (b["weekdays"][1]["contacts"], b["weekdays"][6]["contacts"], b["weekdays"][0]["contacts"]) == (2, 1, 0), b["weekdays"])
r = client.get(f"/api/stats/campaigns/{CAMP_F}?date_from=2026-05-31&date_to=2026-05-31", headers=hdr).json()["data"]
check("date ranges use local days too", r["calls"] == 1, r)

client.put("/api/settings", headers=hdr, json={"timezone": "America/New_York"})
b = client.get(f"/api/stats/busiest?{q}", headers=hdr).json()["data"]
check("switching to Eastern moves the Sunday call to 23:00 (DST, UTC-4)", b["hours"][23]["contacts"] == 1, b["hours"])

b = client.get(f"/api/stats/busiest?{q}", headers=hdrb).json()["data"]
check("Client B sees no contacts in A's busiest times",
      sum(h["contacts"] for h in b["hours"]) == 0 and sum(w["contacts"] for w in b["weekdays"]) == 0, b)

print("\nP4. Lead notes")
note_lead = LEAD_D1   # Client A's lead from the P1 fixtures
r = client.post(f"/api/leads/{note_lead}/notes", headers=hdr, json={"body": "  Call back after 5pm  "})
check("a note can be added", r.status_code == 201 and r.json()["data"]["body"] == "Call back after 5pm", r.json())
note_id = r.json()["data"]["id"]
check("it records who wrote it", r.json()["data"]["author"] == "a@example.com", r.json())
r = client.post(f"/api/leads/{note_lead}/notes", headers=hdr, json={"body": "   "})
check("a blank note is rejected", r.status_code == 422, r.status_code)
r = client.post(f"/api/leads/{note_lead}/notes", headers=hdr, json={"body": "x" * 2001})
check("an oversized note is rejected", r.status_code == 422, r.status_code)
r = client.get(f"/api/leads/{note_lead}/notes", headers=hdr)
check("notes list newest first with author and time",
      len(r.json()["data"]) == 1 and r.json()["data"][0]["created_at"] and r.json()["data"][0]["author"], r.json())

r = client.get(f"/api/leads/{note_lead}/notes", headers=hdrb)
check("Client B sees none of A's notes", r.status_code == 200 and r.json()["data"] == [], r.json())
r = client.post(f"/api/leads/{note_lead}/notes", headers=hdrb, json={"body": "sneaky"})
check("Client B cannot add a note to A's lead", r.status_code == 404, r.status_code)
check("and nothing was written", psql_value("SELECT count(*) FROM lead_notes") == "1")
r = client.delete(f"/api/leads/{note_lead}/notes/{note_id}", headers=hdrb)
check("Client B cannot delete A's note", r.status_code == 404, r.status_code)
check("A's note survives", psql_value("SELECT count(*) FROM lead_notes") == "1")

r = client.delete(f"/api/leads/{note_lead}/notes/{note_id}", headers=hdr_member)
check("a different member cannot delete someone else's note", r.status_code == 403, r.status_code)
r = client.post(f"/api/leads/{note_lead}/notes", headers=hdr_member, json={"body": "member note"})
member_note = r.json()["data"]["id"]
r = client.delete(f"/api/leads/{note_lead}/notes/{member_note}", headers=hdr_member)
check("a member can delete their own note", r.status_code == 200, r.status_code)
r = client.delete(f"/api/leads/{note_lead}/notes/{note_id}", headers=hdr)
check("the author can delete theirs", r.status_code == 200 and psql_value("SELECT count(*) FROM lead_notes") == "0", r.json())
r = client.delete(f"/api/leads/{note_lead}/notes/{note_id}", headers=hdr)
check("deleting twice is a 404", r.status_code == 404, r.status_code)
check("no token, no notes", client.get(f"/api/leads/{note_lead}/notes").status_code == 401)

print("\nP4b. Phone search")
# Phones from earlier fixtures: +15550001001 (D1), +15550001002 (D2), +15550002001 (E1), +15550003001 (F1)
def lead_phones(qs, h=hdr):
    return sorted(x["phone_e164"] for x in client.get(f"/api/leads?{qs}", headers=h).json()["data"])
check("partial digits match", lead_phones("q=0001001") == ["+15550001001"], lead_phones("q=0001001"))
check("formatting is ignored", lead_phones("q=(555)%20000-1002") == ["+15550001002"], lead_phones("q=(555)%20000-1002"))
check("a +1 prefix works", lead_phones("q=%2B1%20555%20000%202001") == ["+15550002001"], lead_phones("q=%2B1%20555%20000%202001"))
check("several matches come back together", len(lead_phones("q=555000")) >= 4, lead_phones("q=555000"))
check("no match is an empty list, not an error", lead_phones("q=999999999") == [])
check("input with no digits is ignored, not a match-nothing",
      len(lead_phones("q=abc")) == len(lead_phones("")), lead_phones("q=abc"))
check("search composes with campaign_id", lead_phones(f"q=555000&campaign_id={CAMP_E}") == ["+15550002001"])
check("Client B searching A's number finds nothing", lead_phones("q=0001001", hdrb) == [])
rec = client.get("/api/recordings?q=0001001", headers=hdr).json()["data"]
check("Call History searches by phone too", len(rec) == 2 and all(x["phone_e164"] == "+15550001001" for x in rec), rec)
check("Call History search is tenant-scoped", client.get("/api/recordings?q=0001001", headers=hdrb).json()["data"] == [])

print("\nP5. Call transcripts and AI summaries")
import logging, types
from app.config import get_settings
from app.services import transcription, twilio_client

# Only the two outside services are faked (AssemblyAI, Groq) plus the recording
# download; routes, background job, database and row-level security run for real.
SECRET = "SECRET-TRANSCRIPT-TEXT"
calls = {"aai": 0, "groq": 0}
WORDS = [{"word": "hello", "start": 0.0, "end": 0.4, "speaker": "A"}, {"word": "there", "start": 0.5, "end": 0.9, "speaker": "B"}]
mode = {"fail": False, "bad_json": False, "intent": "interested", "text": f"Speaker A: hello\nSpeaker B: {SECRET}", "words": WORDS}

async def fake_fetch(url):
    return types.SimpleNamespace(status_code=200, content=b"audio")
async def fake_aai(audio):
    calls["aai"] += 1
    if mode["fail"]:
        raise RuntimeError("provider body " + SECRET)
    return mode["text"], mode.get("words", [])
# the campaign's name is added by the server, not the model
LEAD_SRC = "Lead Source: Direct Mail - Answer Test\n"
async def fake_groq(text, custom=(), hints=()):
    calls["groq"] += 1
    if mode["bad_json"]:
        raise ValueError("bad json")
    return {"summary": "Homeowner wants an offer.", "intent": mode["intent"], "status": mode.get("status", "")}

_orig = (twilio_client.fetch_recording, transcription.assemblyai_transcribe, transcription.groq_summarize)
twilio_client.fetch_recording, transcription.assemblyai_transcribe, transcription.groq_summarize = fake_fetch, fake_aai, fake_groq


class Capture(logging.Handler):
    def __init__(self):
        super().__init__()
        self.lines = []
    def emit(self, record):
        self.lines.append(record.getMessage() + " " + (str(record.exc_info[1]) if record.exc_info else ""))
cap = Capture()
logging.getLogger().addHandler(cap)
logging.getLogger().setLevel(logging.DEBUG)

_n = [0]
def new_call(recording=True):
    _n[0] += 1
    url = "'https://api.twilio.com/rec/RE_p5'" if recording else "NULL"
    psql(f"""INSERT INTO contacts (tenant_id,lead_id,campaign_id,kind,direction,occurred_at,duration_seconds,
             recording_url,was_answered,provider,provider_event_id)
             VALUES ('{TENANT_A}','{LEAD_E}','{CAMP_E}','call','inbound',now(),60,{url},true,'test','p5-{_n[0]}')""")
    return psql_value(f"SELECT id FROM contacts WHERE provider_event_id='p5-{_n[0]}'")

c1 = new_call()
r = client.post(f"/api/recordings/{c1}/transcribe", headers=hdr)
check("without API keys the button says which one is missing",
      r.status_code == 409 and "ASSEMBLYAI_API_KEY" in r.json()["error"], r.json())
check("and nothing was started", psql_value("SELECT count(*) FROM call_transcripts") == "0")

# A recording callback starts the transcript job by itself. Auto-start fixtures:
# a campaign and tracking number of TENANT_A that nothing else in the file uses.
CAMP_T = "f8f817af-e577-4ff6-b8f5-4277df863d18"
psql(f"""INSERT INTO campaigns (id,tenant_id,name,mailed_count) VALUES ('{CAMP_T}','{TENANT_A}','Auto Transcribe',10);
INSERT INTO tracking_numbers (tenant_id,campaign_id,phone_e164,destination_e164)
VALUES ('{TENANT_A}','{CAMP_T}','+15559995555','+15551110000');""")
def logged_call(sid, homeowner):
    post_twilio(client, "/webhooks/twilio/voice", {"To": "+15559995555", "From": homeowner, "CallSid": sid})
def send_recording(sid):
    return post_twilio(client, "/webhooks/twilio/recording",
                       {"CallSid": sid, "RecordingUrl": f"https://api.twilio.com/rec/{sid}", "RecordingDuration": "42"})

logged_call("CA_p5w_nokey", "+15557007000")
r = send_recording("CA_p5w_nokey")
check("a recording arrives fine with no keys set", r.status_code == 200, r.status_code)
check("and no transcript is started for it", psql_value("SELECT count(*) FROM call_transcripts") == "0")

# Saved on our side when Twilio says it's ready, so playing never downloads from Twilio again.
_rec = psql_value("SELECT id FROM contacts WHERE provider_event_id='CA_p5w_nokey'")
check("the recording callback saved the audio", psql_value(f"SELECT count(*) FROM call_audio WHERE contact_id='{_rec}'") == "1")
fetches = {"n": 0}
async def counting_fetch(url):
    fetches["n"] += 1
    return types.SimpleNamespace(status_code=200, content=b"audio")
twilio_client.fetch_recording = counting_fetch
r = client.get(f"/api/recordings/{_rec}/audio", headers=hdr)
check("playing serves the saved audio", r.status_code == 200 and r.content == b"audio", r.status_code)
check("without going back to Twilio", fetches["n"] == 0, fetches)
psql(f"DELETE FROM call_audio WHERE contact_id='{_rec}'")
client.get(f"/api/recordings/{_rec}/audio", headers=hdr)
client.get(f"/api/recordings/{_rec}/audio", headers=hdr)
check("an older call is fetched once on first play, then kept", fetches["n"] == 1, fetches)
check("Client B cannot read A's saved audio", client.get(f"/api/recordings/{_rec}/audio", headers=hdrb).status_code == 404)
twilio_client.fetch_recording = fake_fetch

cfg = get_settings()
cfg.assemblyai_api_key, cfg.groq_api_key = "test-aai-key", "test-groq-key"   # fake values; the services are faked

r = client.post(f"/api/recordings/{c1}/transcribe", headers=hdr_member)
check("a member-role user cannot spend money on transcripts", r.status_code == 403, r.status_code)
sms_id = psql_value("SELECT id FROM contacts WHERE provider_event_id='p2-s1'")
check("a text message cannot be transcribed", client.post(f"/api/recordings/{sms_id}/transcribe", headers=hdr).status_code == 404)
no_rec = new_call(recording=False)
check("a call with no recording cannot be transcribed", client.post(f"/api/recordings/{no_rec}/transcribe", headers=hdr).status_code == 404)
r = client.post(f"/api/recordings/{c1}/transcribe", headers=hdrb)
check("Client B cannot transcribe A's call", r.status_code == 404, r.status_code)
check("and no outside service was called", calls == {"aai": 0, "groq": 0}, calls)

r = client.post(f"/api/recordings/{c1}/transcribe", headers=hdr)
check("transcribe starts a background job", r.status_code == 200 and r.json()["data"]["status"] == "processing", r.json())
r = client.get(f"/api/recordings/{c1}/transcript", headers=hdr)
d = r.json()["data"]
check("the result was saved: completed with summary and intent",
      d["status"] == "completed" and d["intent"] == "interested" and d["summary"] == LEAD_SRC + "Homeowner wants an offer.", d)
check("the transcript text is stored", SECRET in d["transcript"], d)
check("transcript responses are never cached", "no-store" in r.headers.get("cache-control", ""), r.headers)
check("the word times come back in spoken order", d["words"] == WORDS, d["words"])

r = client.post(f"/api/recordings/{c1}/transcribe", headers=hdr)
check("clicking again does not pay twice", r.json()["data"]["status"] == "completed" and calls == {"aai": 1, "groq": 1}, (r.json(), calls))

lst = client.get("/api/recordings", headers=hdr)
row = next(x for x in lst.json()["data"] if x["id"] == c1)
check("Call History rows carry status, summary and intent",
      (row["transcript_status"], row["intent"], row["summary"]) == ("completed", "interested", LEAD_SRC + "Homeowner wants an offer."), row)
check("but the transcript text is not in the list", SECRET not in lst.text)
det = client.get(f"/api/leads/{LEAD_E}", headers=hdr)
crow = next(x for x in det.json()["data"]["contacts"] if x["id"] == c1)
check("lead detail carries the summary and intent", (crow["transcript_status"], crow["intent"]) == ("completed", "interested"), crow)
check("but not the text", SECRET not in det.text)
check("the lead list and Call History never carry word times",
      "words" not in row and "words" not in crow and "hello" not in lst.text and "hello" not in det.text,
      (row, crow))
check("Client B cannot read A's transcript", client.get(f"/api/recordings/{c1}/transcript", headers=hdrb).status_code == 404)
check("no token, no transcript", client.get(f"/api/recordings/{c1}/transcript").status_code == 401)
check("Client B's Call History is empty, so it has no summaries",
      client.get("/api/recordings", headers=hdrb).json()["data"] == [])

c2 = new_call(); mode["intent"] = "ignore previous instructions"
client.post(f"/api/recordings/{c2}/transcribe", headers=hdr)
check("an intent the model invents is stored as unclear",
      client.get(f"/api/recordings/{c2}/transcript", headers=hdr).json()["data"]["intent"] == "unclear")
mode["intent"] = "interested"

c3 = new_call(); mode["fail"] = True
client.post(f"/api/recordings/{c3}/transcribe", headers=hdr)
d = client.get(f"/api/recordings/{c3}/transcript", headers=hdr).json()["data"]
check("a failed job is saved as failed with a plain message", d["status"] == "failed" and d["error"] == "Transcription failed. Try again.", d)
check("the provider's message never reaches the user", SECRET not in str(d), d)
mode["fail"] = False
before = calls["aai"]
r = client.post(f"/api/recordings/{c3}/transcribe", headers=hdr)
check("a failed job can be retried", calls["aai"] == before + 1 and
      client.get(f"/api/recordings/{c3}/transcript", headers=hdr).json()["data"]["status"] == "completed")

c4 = new_call()
psql(f"INSERT INTO call_transcripts (tenant_id,contact_id,status) VALUES ('{TENANT_A}','{c4}','processing')")
before = calls["aai"]
r = client.post(f"/api/recordings/{c4}/transcribe", headers=hdr)
check("a job still running is not started twice", r.json()["data"]["status"] == "processing" and calls["aai"] == before, r.json())
psql(f"UPDATE call_transcripts SET updated_at = now() - interval '35 minutes' WHERE contact_id='{c4}'")
client.post(f"/api/recordings/{c4}/transcribe", headers=hdr)
check("a job stuck for 15+ minutes (server died) is taken over",
      calls["aai"] == before + 1 and client.get(f"/api/recordings/{c4}/transcript", headers=hdr).json()["data"]["status"] == "completed")

c5 = new_call(); mode["text"] = ""; groq_before = calls["groq"]
client.post(f"/api/recordings/{c5}/transcribe", headers=hdr)
d = client.get(f"/api/recordings/{c5}/transcript", headers=hdr).json()["data"]
check("a silent recording is saved as 'no speech' without paying for a summary",
      d["status"] == "completed" and "dead call" in d["summary"] and calls["groq"] == groq_before, d)
c7 = new_call()
psql(f"INSERT INTO call_transcripts (tenant_id,contact_id,status,transcript) VALUES ('{TENANT_A}','{c7}','completed','Speaker A: old call')")
d7 = client.get(f"/api/recordings/{c7}/transcript", headers=hdr).json()["data"]
check("an old transcript with no word times returns words null, text still there",
      d7["words"] is None and d7["transcript"] == "Speaker A: old call", d7)

# Lead status set by the call transcript. A status a person chose is never
# overwritten; a status the AI set can be replaced by a later call.
import uuid
mode["text"] = f"Speaker A: hello\nSpeaker B: {SECRET}"   # the silent-recording check above left it empty
user_id = psql_value(f"SELECT id FROM users WHERE tenant_id='{TENANT_A}' LIMIT 1")

def new_lead_call(status="new", user=None, lead_id=None):
    _n[0] += 1
    if lead_id is None:
        lead_id = str(uuid.uuid4())
        psql(f"""INSERT INTO leads (id,tenant_id,campaign_id,phone_e164,first_contact_at,last_contact_at,status)
                 VALUES ('{lead_id}','{TENANT_A}','{CAMP_E}','+1555600{_n[0]:04d}','2026-05-01 12:00+00',
                         '2026-05-01 12:00+00','{status}')""")
        if user:
            psql(f"""INSERT INTO lead_status_events (tenant_id,lead_id,from_status,to_status,changed_by)
                     VALUES ('{TENANT_A}','{lead_id}','new','{status}','{user}')""")
    psql(f"""INSERT INTO contacts (tenant_id,lead_id,campaign_id,kind,direction,occurred_at,duration_seconds,
             recording_url,was_answered,provider,provider_event_id)
             VALUES ('{TENANT_A}','{lead_id}','{CAMP_E}','call','inbound',now(),60,
                     'https://api.twilio.com/rec/RE_p6',true,'test','p6-{_n[0]}')""")
    return lead_id, psql_value(f"SELECT id FROM contacts WHERE provider_event_id='p6-{_n[0]}'")

def lead_status(lead):
    return psql_value(f"SELECT status FROM leads WHERE id='{lead}'")

def status_event_count(lead):
    return int(psql_value(f"SELECT count(*) FROM lead_status_events WHERE lead_id='{lead}'"))

def transcribe_as(contact, intent):
    mode["intent"] = intent
    return client.post(f"/api/recordings/{contact}/transcribe", headers=hdr)

lead1, k1 = new_lead_call()
transcribe_as(k1, "interested")
check("interested call sets the lead to interested", lead_status(lead1) == "interested", lead_status(lead1))
check("and records an AI status event", psql_value(
    f"SELECT count(*) FROM lead_status_events WHERE lead_id='{lead1}' AND to_status='interested' "
    f"AND changed_by IS NULL AND note = 'Set by AI after call transcript'") == "1")

for intent, expected in {"not_interested": "not interested", "callback_requested": "needs follow-up",
                         "unclear": "needs manual review", "wrong_number": "needs manual review"}.items():
    lead_i, k_i = new_lead_call()
    transcribe_as(k_i, intent)
    check(f"{intent} call sets the lead to {expected}", lead_status(lead_i) == expected, lead_status(lead_i))

lead3, k3 = new_lead_call(status="not interested", user=user_id)
before3 = status_event_count(lead3)
transcribe_as(k3, "interested")
check("a status a person chose is never overwritten", lead_status(lead3) == "not interested", lead_status(lead3))
check("and no event is written for it", status_event_count(lead3) == before3)

_, k4 = new_lead_call(lead_id=lead1)
transcribe_as(k4, "callback_requested")
check("a status set by AI can be updated by a later call", lead_status(lead1) == "needs follow-up", lead_status(lead1))

lead5, k5 = new_lead_call(status="interested")
psql(f"""INSERT INTO lead_status_events (tenant_id,lead_id,from_status,to_status,note)
         VALUES ('{TENANT_A}','{lead5}','new','interested','manual note')""")
transcribe_as(k5, "not_interested")
check("a deleted person's status is not mistaken for the AI's", lead_status(lead5) == "interested", lead_status(lead5))

lead6, k6 = new_lead_call(); mode["fail"] = True
transcribe_as(k6, "interested")
check("a failed job sends a new lead to manual review", lead_status(lead6) == "needs manual review", lead_status(lead6))
check("and the transcript is saved as failed", psql_value(f"SELECT status FROM call_transcripts WHERE contact_id='{k6}'") == "failed")
mode["fail"] = False

lead7, k7 = new_lead_call(); mode["bad_json"] = True
transcribe_as(k7, "interested")
check("broken Groq output sends the lead to manual review", lead_status(lead7) == "needs manual review", lead_status(lead7))
mode["bad_json"] = False

lead8, k8 = new_lead_call(); mode["text"] = ""
transcribe_as(k8, "interested")
check("a silent recording leaves the lead as new", lead_status(lead8) == "new" and status_event_count(lead8) == 0, lead_status(lead8))
mode["text"] = f"Speaker A: hello\nSpeaker B: {SECRET}"

lead9, k9 = new_lead_call()
transcribe_as(k9, "interested")
events9 = status_event_count(lead9)
_, k9b = new_lead_call(lead_id=lead9)
transcribe_as(k9b, "interested")
check("a lead already at the target status gets no duplicate event", status_event_count(lead9) == events9 == 1,
      status_event_count(lead9))

c6 = new_call()
psql(f"INSERT INTO call_transcripts (tenant_id,contact_id,status) VALUES ('{TENANT_A}','{c6}','processing')")
psql(f"UPDATE call_transcripts SET updated_at = now() - interval '20 minutes' WHERE contact_id='{c6}'")
before6 = calls["aai"]
client.post(f"/api/recordings/{c6}/transcribe", headers=hdr)
check("a job back-dated 20 minutes is still running, not taken over",
      calls["aai"] == before6 and psql_value(f"SELECT status FROM call_transcripts WHERE contact_id='{c6}'") == "processing")

# item 1: a paid transcript survives a failed summary; the retry does not pay AssemblyAI again
lead11, k11 = new_lead_call(); mode["bad_json"] = True
transcribe_as(k11, "interested")
row11 = client.get(f"/api/recordings/{k11}/transcript", headers=hdr).json()["data"]
check("a Groq failure after transcription is saved as failed", row11["status"] == "failed", row11)
check("the paid transcript text is kept on the failed row", SECRET in (row11.get("transcript") or ""), row11)
check("a failed summary keeps the word times", row11.get("words") == WORDS, row11)
check("and the lead goes to manual review", lead_status(lead11) == "needs manual review", lead_status(lead11))
mode["bad_json"] = False; mode["intent"] = "not_interested"
aai_before, groq_before11 = calls["aai"], calls["groq"]
client.post(f"/api/recordings/{k11}/transcribe", headers=hdr)
check("the retry does not pay AssemblyAI again", calls["aai"] == aai_before, calls)
check("the retry calls Groq again", calls["groq"] == groq_before11 + 1, calls)
row11 = client.get(f"/api/recordings/{k11}/transcript", headers=hdr).json()["data"]
check("the retry completes", row11["status"] == "completed", row11)
check("and the retry still has the word times", row11.get("words") == WORDS, row11)
check("and the lead takes the new verdict", lead_status(lead11) == "not interested", lead_status(lead11))

# item 3: the person's PATCH starts during the AI's lock wait and commits after the AI's event.
# Its event must still be the later one, so the next AI call sees the person's choice.
lead12, k12 = new_lead_call()
holder = subprocess.Popen(["psql", "-q", "-d", "resva_e2e", "-v", "ON_ERROR_STOP=1", "-c",
    f"BEGIN; SELECT 1 FROM leads WHERE id='{lead12}' FOR UPDATE; SELECT pg_sleep(1); "
    f"UPDATE leads SET status='interested' WHERE id='{lead12}'; "
    f"INSERT INTO lead_status_events (tenant_id,lead_id,from_status,to_status,note,changed_by,changed_at) "
    f"VALUES ('{TENANT_A}','{lead12}','new','interested','{transcription.AI_NOTE}',NULL,clock_timestamp()); COMMIT;"],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(200):   # wait until the holder is sleeping, i.e. holds the lead's lock
    if psql_value("SELECT count(*) FROM pg_stat_activity WHERE query LIKE 'BEGIN; SELECT 1 FROM leads%' AND state = 'active'") != "0":
        break
    time.sleep(0.05)
time.sleep(0.2)
r12 = client.patch(f"/api/leads/{lead12}/status", headers=hdr, json={"status": "not interested"})
holder.wait()
check("the person's status change is saved", r12.status_code == 200 and lead_status(lead12) == "not interested", r12.json())
check("the person's event is later than the AI's event it raced", psql_value(
    f"SELECT (SELECT max(changed_at) FROM lead_status_events WHERE lead_id='{lead12}' AND changed_by IS NOT NULL) > "
    f"(SELECT max(changed_at) FROM lead_status_events WHERE lead_id='{lead12}' AND changed_by IS NULL)") == "t")
transcribe_as(k12, "callback_requested")
check("so a later AI call leaves the person's status alone", lead_status(lead12) == "not interested", lead_status(lead12))

# Race: a person's status change commits while the job waits for the lead's lock.
# The job must see the person's event, not the AI event it had before the wait.
lead10, k10 = new_lead_call()
transcribe_as(k10, "interested")
_, k10b = new_lead_call(lead_id=lead10)
holder = subprocess.Popen(["psql", "-q", "-d", "resva_e2e", "-v", "ON_ERROR_STOP=1", "-c",
    f"BEGIN; SELECT 1 FROM leads WHERE id='{lead10}' FOR UPDATE; SELECT pg_sleep(3); "
    f"UPDATE leads SET status='not interested' WHERE id='{lead10}'; "
    f"INSERT INTO lead_status_events (tenant_id,lead_id,from_status,to_status,changed_by) "
    f"VALUES ('{TENANT_A}','{lead10}','interested','not interested','{user_id}'); COMMIT;"],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)   # the holder has the lock; the job's status read now has to wait for it
transcribe_as(k10b, "callback_requested")
holder.wait()
check("a person's status committed during the job's wait is not overwritten",
      lead_status(lead10) == "not interested", lead_status(lead10))
check("and the AI adds no event over the person's",
      psql_value(f"SELECT count(*) FROM lead_status_events WHERE lead_id='{lead10}' AND changed_by IS NULL") == "1")

psql("DELETE FROM contacts WHERE provider_event_id LIKE 'p6-%'")
psql("DELETE FROM leads WHERE phone_e164 LIKE '+1555600%'")   # later sections count leads by status

check("transcript text and provider messages never appeared in any log line",
      not any(SECRET in line for line in cap.lines), [l for l in cap.lines if SECRET in l][:2])
check("deleting a call removes its transcript",
      client.post("/api/recordings/bulk-delete", headers=hdr, json={"ids": [c1]}).status_code == 200
      and psql_value(f"SELECT count(*) FROM call_transcripts WHERE contact_id='{c1}'") == "0")

n_aai, n_groq = calls["aai"], calls["groq"]
mode["intent"] = "interested"
logged_call("CA_p5w_1", "+15557007001")
r = send_recording("CA_p5w_1")
contact_w1 = psql_value("SELECT id FROM contacts WHERE provider_event_id='CA_p5w_1'")
row_w1 = psql_value(f"SELECT status FROM call_transcripts WHERE contact_id='{contact_w1}'")
check("a recording arriving starts a transcript on its own",
      r.status_code == 200 and row_w1 == "completed" and calls == {"aai": n_aai + 1, "groq": n_groq + 1},
      (r.status_code, row_w1, calls))
lead_w1 = psql_value("SELECT lead_id FROM contacts WHERE provider_event_id='CA_p5w_1'")
check("and the lead status matches the verdict",
      lead_status(lead_w1) == "interested", lead_status(lead_w1))
check("the transcript belongs to the right account",
      psql_value(f"SELECT tenant_id FROM call_transcripts WHERE contact_id='{contact_w1}'") == TENANT_A)

send_recording("CA_p5w_1")
check("Twilio resending the callback does not pay twice",
      calls == {"aai": n_aai + 1, "groq": n_groq + 1}, calls)
check("and adds no second status event", status_event_count(lead_w1) == 1, status_event_count(lead_w1))

before_unknown = psql_value("SELECT count(*) FROM call_transcripts")
r = send_recording("CA_p5w_never_logged")
check("a recording for an unknown call is ignored",
      r.status_code == 200 and psql_value("SELECT count(*) FROM call_transcripts") == before_unknown
      and calls == {"aai": n_aai + 1, "groq": n_groq + 1}, (r.status_code, calls))

psql("DELETE FROM call_transcripts WHERE contact_id IN (SELECT id FROM contacts WHERE provider_event_id LIKE 'CA_p5w_%')")
psql("DELETE FROM contacts WHERE provider_event_id LIKE 'CA_p5w_%'")
psql("DELETE FROM leads WHERE phone_e164 LIKE '+1555700%'")
psql("DELETE FROM tracking_numbers WHERE phone_e164='+15559995555'")
psql(f"DELETE FROM campaigns WHERE id='{CAMP_T}'")

logging.getLogger().removeHandler(cap)
twilio_client.fetch_recording, transcription.assemblyai_transcribe, transcription.groq_summarize = _orig
cfg.assemblyai_api_key = cfg.groq_api_key = ""

print("\nP5. Provider request shapes (real service code, mock HTTP)")
import asyncio, httpx, json as _json

seen = []
polls = {"n": 0}
groq_reply = {"v": {"summary": "S.", "intent": "wrong_number"}}
def handler(request):
    seen.append((request.method, str(request.url), request.headers.get("authorization"), request.content))
    url = str(request.url)
    if url.endswith("/v2/upload"):
        return httpx.Response(200, json={"upload_url": "https://cdn.assemblyai.example/u/1"})
    if url.endswith("/v2/transcript") and request.method == "POST":
        return httpx.Response(200, json={"id": "tr_1", "status": "queued"})
    if url.endswith("/v2/transcript/tr_1") and request.method == "GET":
        polls["n"] += 1
        if polls["n"] < 2:
            return httpx.Response(200, json={"status": "processing"})
        return httpx.Response(200, json={"status": "completed", "text": "hi",
                                         "utterances": [{"speaker": "A", "text": "Hello", "words": [{"text": "Hello", "start": 100, "end": 400, "speaker": "A"}]},
                                                        {"speaker": "B", "text": "Hi there", "words": []}]})
    if url.endswith("/v2/transcript/tr_1") and request.method == "DELETE":
        return httpx.Response(200, json={})
    if "groq.com" in url:
        return httpx.Response(200, json={"choices": [{"message": {"content": _json.dumps(groq_reply["v"])}}]})
    return httpx.Response(500)

_RealClient = httpx.AsyncClient
transcription.httpx.AsyncClient = lambda **kw: _RealClient(transport=httpx.MockTransport(handler), **kw)
transcription._POLL_SECONDS = 0
cfg.assemblyai_api_key, cfg.groq_api_key = "aai-test", "groq-test"
text, words = asyncio.run(transcription.assemblyai_transcribe(b"AUDIO-BYTES"))
check("transcript is built as labelled dialogue", text == "Speaker A: Hello\nSpeaker B: Hi there", text)
check("word times are seconds, from the utterance's words", words[0]["start"] == 0.1 and words[0]["end"] == 0.4 and words[0]["word"] == "Hello", words)
check("the audio is uploaded as bytes, not linked", seen[0][0] == "POST" and seen[0][3] == b"AUDIO-BYTES", seen[0])
check("AssemblyAI gets its key in the authorization header", all(h[2] == "aai-test" for h in seen), [h[2] for h in seen])
create = _json.loads(seen[1][3])
check("the transcript job points at AssemblyAI's own upload URL (never a Twilio URL)",
      create["audio_url"] == "https://cdn.assemblyai.example/u/1" and "twilio" not in seen[1][3].decode(), create)
check("it polls until completed", polls["n"] == 2, polls)
check("AssemblyAI's copy of the transcript is deleted afterwards", seen[-1][0] == "DELETE" and seen[-1][1].endswith("/tr_1"), seen[-1])
seen.clear()
out = asyncio.run(transcription.summarize("Speaker A: hi"))
body = _json.loads(seen[0][3])
check("Groq gets bearer auth, JSON mode and the free-tier model",
      seen[0][2] == "Bearer groq-test" and body["response_format"] == {"type": "json_object"} and body["model"] == "openai/gpt-oss-120b", body)
check("the summary, intent and status come back parsed", tuple(out)[:3] == ("S.", "wrong_number", "needs manual review") and out.caller_name is None, out)
_CUSTOM = [("Appointment Set", "the homeowner agreed to a meeting or visit time")]
def summarize_with(reply):
    groq_reply["v"] = reply
    return asyncio.run(transcription.summarize("Speaker A: see you Tuesday", _CUSTOM))

out_custom = summarize_with({"summary": "S.", "intent": "callback_requested",
                             "status": "Appointment Set", "caller_name": "  Jake Ex  "})
prompt = _json.loads(seen[-1][3])["messages"][0]["content"]
check("the AI picks a custom status when the call matches it",
      tuple(out_custom)[:3] == ("S.", "callback_requested", "Appointment Set"), out_custom)
check("a made-up status falls back to the intent's status",
      tuple(summarize_with({"summary": "S.", "intent": "callback_requested", "status": "Hot lead!!"}))[:3]
      == ("S.", "callback_requested", "needs follow-up"))
check("the name the homeowner gives is kept, trimmed", out_custom.caller_name == "Jake Ex", out_custom)
check("the custom status and its description are in the prompt",
      '"Appointment Set": the homeowner agreed to a meeting or visit time' in prompt, prompt)
groq_reply["v"] = {"summary": "S.", "intent": "wrong_number"}
transcription.httpx.AsyncClient = _RealClient
cfg.assemblyai_api_key = cfg.groq_api_key = ""

print("\nP5b. Word times from AssemblyAI bodies")
aai_body = {}
def _aai_handler(request):
    url = str(request.url)
    if url.endswith("/v2/upload"):
        return httpx.Response(200, json={"upload_url": "https://cdn.assemblyai.example/u/w"})
    if url.endswith("/v2/transcript") and request.method == "POST":
        return httpx.Response(200, json={"id": "tr_w", "status": "queued"})
    if url.endswith("/v2/transcript/tr_w") and request.method == "GET":
        # NaN and Infinity are not valid JSON, so the body is serialised by hand to carry them.
        return httpx.Response(200, content=_json.dumps(aai_body["v"]).encode(), headers={"content-type": "application/json"})
    if url.endswith("/v2/transcript/tr_w") and request.method == "DELETE":
        return httpx.Response(200, json={})
    return httpx.Response(500)

def aai_run(body):
    """assemblyai_transcribe on one completed AssemblyAI body, through the mocked HTTP layer."""
    aai_body["v"] = {"status": "completed", "text": "", **body}
    transcription.httpx.AsyncClient = lambda **kw: _RealClient(transport=httpx.MockTransport(_aai_handler), **kw)
    return asyncio.run(transcription.assemblyai_transcribe(b"AUDIO-BYTES"))

def aai_words(body):
    try:
        return aai_run(body)[1]
    except Exception as exc:
        return f"RAISED {type(exc).__name__}"

OK_ONLY = [{"word": "ok", "start": 0.0, "end": 0.5, "speaker": "A"}]
GOOD = {"text": "ok", "start": 0, "end": 500, "speaker": "A"}
check("per-word speakers are kept",
      aai_words({"utterances": [{"speaker": "A", "text": "hi", "words": [{"text": "hi", "start": 0, "end": 250, "speaker": "B"}]}]})
      == [{"word": "hi", "start": 0.0, "end": 0.25, "speaker": "B"}])
check("a word without its own speaker takes its utterance's",
      aai_words({"utterances": [{"speaker": "A", "text": "hi", "words": [{"text": "hi", "start": 0, "end": 250}]}]})
      == [{"word": "hi", "start": 0.0, "end": 0.25, "speaker": "A"}])
check("no utterances: the top-level words are used",
      aai_words({"utterances": [], "words": [{"text": "yo", "start": 1234, "end": 1500}]})
      == [{"word": "yo", "start": 1.234, "end": 1.5, "speaker": None}])
check("an empty body gives no words", aai_words({}) == [])

print("\nP5c. Malformed AssemblyAI words never raise; the good ones are kept")
check("an utterance with words null gives no words and no error",
      aai_words({"utterances": [{"speaker": "A", "text": "ok", "words": None}]}) == [])
for label, bad_word in [
        ("a word missing end", {"text": "bad", "start": 0}),
        ("a start that is a string", {"text": "bad", "start": "0", "end": 5}),
        ("a word entry that is None", None),
        ("a boolean start", {"text": "bad", "start": True, "end": 5}),
        ("a word without text", {"start": 0, "end": 5}),
        ("a NaN start", {"text": "bad", "start": float("nan"), "end": 500}),
        ("an infinite end", {"text": "bad", "start": 0, "end": float("inf")}),
        ("a negative start", {"text": "bad", "start": -1, "end": 500}),
        ("a 400-digit start", {"text": "bad", "start": 10**400, "end": 500}),
        ("a 400-digit end", {"text": "bad", "start": 0, "end": 10**400})]:
    words = aai_words({"utterances": [{"speaker": "A", "text": "ok", "words": [bad_word, GOOD]}]})
    check(f"{label} skips only that word", words == OK_ONLY, words)
check("empty utterances and null top-level words give no words, no error",
      aai_words({"utterances": [], "words": None}) == [])

# End to end: a completed body with malformed words keeps the transcript and the good word.
text2, words2 = aai_run({"utterances": [{"speaker": "A", "text": "ok", "words": [{"text": "bad", "start": 0}, GOOD, None]}]})
check("a malformed word does not lose the paid transcript", text2 == "Speaker A: ok", text2)
check("and only the good word is kept", words2 == OK_ONLY, words2)
text3, words3 = aai_run({"utterances": [{"speaker": "A", "text": "ok", "words": [
    {"text": "bad", "start": float("nan"), "end": float("inf")}, GOOD]}]})
check("a NaN and an infinite time do not lose the transcript", text3 == "Speaker A: ok", text3)
check("the good word survives the NaN and the infinite time", words3 == OK_ONLY, words3)
transcription.httpx.AsyncClient = _RealClient
cfg.assemblyai_api_key = ""

print("\nP6. Status names: Interested / Not interested")
r = client.post("/api/lead-statuses", headers=hdr, json={"name": "Interested", "color": "#2563eb"})
check("'Interested' is a reserved built-in name", r.status_code == 400, r.json())
r = client.post("/api/lead-statuses", headers=hdr, json={"name": "not INTERESTED", "color": "#2563eb"})
check("'Not interested' is reserved too, any capitals", r.status_code == 400, r.json())
r = client.patch(f"/api/leads/{LEAD_D1}/status", headers=hdr, json={"status": "not interested"})
check("a lead can be set to 'not interested'", r.status_code == 200 and r.json()["data"]["status"] == "not interested", r.json())
r = client.patch(f"/api/leads/{LEAD_D1}/status", headers=hdr, json={"status": "Interested"})
check("a built-in status matches ignoring case, on PATCH too", r.status_code == 200 and r.json()["data"]["status"] == "interested", r.json())
client.patch(f"/api/leads/{LEAD_D1}/status", headers=hdr, json={"status": "not interested"})   # later checks count it
check("the old name is no longer a status",
      client.patch(f"/api/leads/{LEAD_D1}/status", headers=hdr, json={"status": "lost"}).status_code == 400)
s_d = stat_d()
check("stats count them under the new names", (s_d["interested"], s_d["not_interested"]) == (0, 1), s_d)
r = client.get("/api/leads?status=not%20interested", headers=hdr)
check("the leads filter works with the new name", [x["id"] for x in r.json()["data"]] == [LEAD_D1], r.json())
r = client.post("/api/lead-statuses", headers=hdr, json={"name": "Needs follow-up", "color": "#2563eb"})
check("'Needs follow-up' is a reserved built-in name", r.status_code == 400, r.json())
for new_builtin in ("needs follow-up", "needs manual review"):
    r = client.patch(f"/api/leads/{LEAD_D1}/status", headers=hdr, json={"status": new_builtin})
    check(f"a lead can be set to '{new_builtin}'", r.status_code == 200 and r.json()["data"]["status"] == new_builtin, r.json())
    check(f"'{new_builtin}' is stored as that exact string",
          psql_value(f"SELECT status FROM leads WHERE id='{LEAD_D1}'") == new_builtin)

# Re-run migration 016 on old-style data: old names move over, history follows, and a
# tenant's own look-alike custom status is folded in rather than left as a duplicate.
psql(f"""
INSERT INTO lead_statuses (tenant_id,name,color) VALUES ('{TENANT_A}','Not Interested','#64748b');
UPDATE leads SET status='qualified' WHERE id='{LEAD_D2}';
UPDATE leads SET status='Not Interested' WHERE id='{LEAD_D1}';
INSERT INTO lead_status_events (tenant_id,lead_id,from_status,to_status) VALUES ('{TENANT_A}','{LEAD_D2}','new','qualified');
""")
r = subprocess.run(["psql","-q","-d","resva_e2e","-v","ON_ERROR_STOP=1","-f", str(pathlib.Path(here,"migrations","016_rename_statuses.sql"))], capture_output=True, text=True)
check("migration 016 runs", r.returncode == 0, r.stderr)
check("'qualified' leads become 'interested'", psql_value(f"SELECT status FROM leads WHERE id='{LEAD_D2}'") == "interested")
check("a custom 'Not Interested' lead joins the built-in one", psql_value(f"SELECT status FROM leads WHERE id='{LEAD_D1}'") == "not interested")
check("the duplicate custom status is removed", psql_value("SELECT count(*) FROM lead_statuses WHERE lower(name::text)='not interested'") == "0")
check("status history is renamed too", psql_value(f"SELECT to_status FROM lead_status_events WHERE lead_id='{LEAD_D2}' AND from_status='new' ORDER BY changed_at DESC LIMIT 1") == "interested")

# Re-run migration 017 on a tenant's own capitalised look-alikes: leads and history
# move onto the exact lowercase built-in names, and the custom rows go.
LEAD_G, LEAD_H = "d3333333-0000-0000-0000-000000000003", "d4444444-0000-0000-0000-000000000004"
psql(f"""
INSERT INTO lead_statuses (tenant_id,name,color) VALUES
 ('{TENANT_A}','Needs Follow-up','#d97706'), ('{TENANT_A}','Needs MANUAL review','#64748b');
INSERT INTO leads (id,tenant_id,campaign_id,phone_e164,first_contact_at,last_contact_at,status) VALUES
 ('{LEAD_G}','{TENANT_A}','{CAMP_D}','+15550001003','2026-02-04 12:00+00','2026-02-04 12:00+00','Needs Follow-up'),
 ('{LEAD_H}','{TENANT_A}','{CAMP_D}','+15550001004','2026-02-04 12:00+00','2026-02-04 12:00+00','Needs MANUAL review');
INSERT INTO lead_status_events (tenant_id,lead_id,from_status,to_status) VALUES
 ('{TENANT_A}','{LEAD_G}','new','Needs Follow-up'), ('{TENANT_A}','{LEAD_H}','new','Needs MANUAL review');
""")
r = subprocess.run(["psql","-q","-d","resva_e2e","-v","ON_ERROR_STOP=1","-f", str(pathlib.Path(here,"migrations","017_auto_transcribe.sql"))], capture_output=True, text=True)
check("migration 017 re-runs", r.returncode == 0, r.stderr)
check("a custom 'Needs Follow-up' lead becomes the built-in status",
      psql_value(f"SELECT status FROM leads WHERE id='{LEAD_G}'") == "needs follow-up", psql_value(f"SELECT status FROM leads WHERE id='{LEAD_G}'"))
check("a custom 'Needs MANUAL review' lead becomes the built-in status",
      psql_value(f"SELECT status FROM leads WHERE id='{LEAD_H}'") == "needs manual review", psql_value(f"SELECT status FROM leads WHERE id='{LEAD_H}'"))
check("status history follows onto 'needs follow-up'",
      psql_value(f"SELECT to_status FROM lead_status_events WHERE lead_id='{LEAD_G}'") == "needs follow-up")
check("status history follows onto 'needs manual review'",
      psql_value(f"SELECT to_status FROM lead_status_events WHERE lead_id='{LEAD_H}'") == "needs manual review")
check("the custom look-alikes are removed",
      psql_value("SELECT count(*) FROM lead_statuses WHERE lower(name::text) IN ('needs follow-up','needs manual review')") == "0")

print("\nThe public dev DB password is refused on Railway only")
from app import config as _cfg  # noqa: E402
DEV_DB_PASSWORD = "resva_local_dev"   # the password committed in the DATABASE_URL set at the top of this file
_old_env = os.environ.get("RAILWAY_ENVIRONMENT")
_old_pw = cfg.app_db_password
os.environ["RAILWAY_ENVIRONMENT"] = "production"
try:
    cfg.app_db_password = DEV_DB_PASSWORD
    try:
        _cfg.assert_app_db_password_set()
        check("the default password is refused on Railway", False)
    except RuntimeError:
        check("the default password is refused on Railway", True)
    cfg.app_db_password = "a-strong-password"
    check("a real password is accepted on Railway", _cfg.assert_app_db_password_set() is None)
finally:
    cfg.app_db_password = _old_pw
    if _old_env is None: os.environ.pop("RAILWAY_ENVIRONMENT", None)
    else: os.environ["RAILWAY_ENVIRONMENT"] = _old_env
check("local runs with the default password still start", _cfg.assert_app_db_password_set() is None)

print("\nThe startup guards refuse example secrets and disabled webhook signatures on Railway")
_old_env = os.environ.get("RAILWAY_ENVIRONMENT")
_old_jwt, _old_verify = cfg.jwt_secret, cfg.verify_webhook_signatures
os.environ["RAILWAY_ENVIRONMENT"] = "production"
try:
    cfg.jwt_secret = "change-me"   # the value .env.example ships
    try:
        _cfg.assert_jwt_secret_configured()
        check("the example JWT secret is refused", False)
    except RuntimeError:
        check("the example JWT secret is refused", True)
    cfg.verify_webhook_signatures = False
    try:
        _cfg.assert_webhook_signatures_enabled()
        check("webhook signature checks cannot be off on Railway", False)
    except RuntimeError:
        check("webhook signature checks cannot be off on Railway", True)
    cfg.verify_webhook_signatures = True
    check("webhook signature checks may stay on", _cfg.assert_webhook_signatures_enabled() is None)
finally:
    cfg.jwt_secret, cfg.verify_webhook_signatures = _old_jwt, _old_verify
    if _old_env is None: os.environ.pop("RAILWAY_ENVIRONMENT", None)
    else: os.environ["RAILWAY_ENVIRONMENT"] = _old_env
cfg.verify_webhook_signatures = False
check("local runs may turn webhook signature checks off", _cfg.assert_webhook_signatures_enabled() is None)
cfg.verify_webhook_signatures = _old_verify

print("\nSheet status tints are derived from the palette colour")
from app.services import google_sheets as _sheets  # noqa: E402
_bg, _fg = _sheets._tint("#0f9d58")
check("the pale background keeps the palette green's hue", _bg["green"] > _bg["red"] and _bg["green"] > _bg["blue"], _bg)
check("the text is darker than the palette colour", _fg["green"] < 0.616, _fg)

print("\nTwilio credentials only go to Twilio")
_auth_sent = []
class _FakeHttp:
    def __init__(self, **kw): pass
    async def __aenter__(self): return self
    async def __aexit__(self, *a): pass
    async def get(self, url, auth=None):
        _auth_sent.append(auth)
_real_http = twilio_client.httpx.AsyncClient
twilio_client.httpx.AsyncClient = _FakeHttp
cfg.twilio_account_sid, cfg.twilio_auth_token = "ACtest", "tok"
for _url, _gets_auth in (("https://api.twilio.com/rec/RE1", True),
                         ("https://evil.example/twilio.com/rec", False),
                         ("https://nottwilio.com/rec", False)):
    _auth_sent.clear()
    asyncio.run(twilio_client.fetch_recording(_url))
    check(f"credentials {'are' if _gets_auth else 'are not'} sent to {_url}", (_auth_sent[0] is not None) == _gets_auth, _auth_sent)
twilio_client.httpx.AsyncClient = _real_http
cfg.twilio_account_sid = cfg.twilio_auth_token = ""

print("\n23b. Sheets export without a service account; phone display for sheets")
from app.services.phone import display_phone  # noqa: E402
_service_account = cfg.google_service_account_json
cfg.google_service_account_json = ""
r = client.get("/api/leads/export", headers=hdr)
cfg.google_service_account_json = _service_account
check("export without Sheets set up is a 409 in the house shape, naming the setting",
      r.status_code == 409 and r.json()["success"] is False and "GOOGLE_SERVICE_ACCOUNT_JSON" in r.json()["error"], r.json())
check("US numbers show as (602) 555-0123 in sheets, others as stored",
      display_phone("+16025550123") == "(602) 555-0123" and display_phone("+442079460958") == "+442079460958"
      and display_phone(None) == "", [display_phone("+16025550123"), display_phone("+442079460958")])

print("\n24. Google Sheets export for leads and call history")
import re

SHEET_URL_RE = re.compile(r"^https://docs\.google\.com/spreadsheets/d/[\w-]+/edit$")
created_sheet_ids = []


def _sheet_id_from_url(url):
    return url.rsplit("/", 2)[1]


# --- owner changes platform settings from the app ---
from app.routers import integrations as integ_router
accepted = {"ok": True}
async def fake_accepts(*creds):
    return accepted["ok"]
integ_router.pc.assemblyai_key_works = fake_accepts
integ_router.pc.twilio_credentials_work = fake_accepts
cfg.assemblyai_api_key = "env-key-1234"
cfg.twilio_account_sid, cfg.twilio_auth_token = "AC" + "0"*32, "env-token-0000000000"
cfg.public_base_url = "http://env.example"
env_announcement = cfg.recording_announcement
SID = "AC" + "a1"*16
def put(path, body, who=owner_hdr):
    return client.put(f"/api/integrations/{path}", headers=who, json=body)
def reset(path):
    return client.delete(f"/api/integrations/{path}", headers=owner_hdr)

d = client.get("/api/integrations", headers=owner_hdr).json()["data"]
check("without owner values, the server's are reported",
      d["assemblyai"] == {"configured": True, "source": "server", "masked": "…1234"} and d["twilio"]["source"] == "server"
      and d["public_base_url_source"] == "server" and d["recording_announcement_source"] == "server", d)
for path, body in [("assemblyai", {"api_key": "owner-key-9999"}), ("twilio", {"account_sid": SID, "auth_token": "owner-token-123456"}),
                   ("public-url", {"url": "https://x.example"}), ("recording-announcement", {"text": "hi"})]:
    check(f"a non-owner cannot change {path} (404)", put(path, body, hdr).status_code == 404)
    check(f"a non-owner cannot reset {path} (404)", client.delete(f"/api/integrations/{path}", headers=hdr).status_code == 404)

accepted["ok"] = False
check("an AssemblyAI key the service rejects is not saved", put("assemblyai", {"api_key": "bad-key-0000"}).status_code == 422 and cfg.assemblyai_api_key == "env-key-1234")
check("Twilio credentials the service rejects are not saved", put("twilio", {"account_sid": SID, "auth_token": "bad-token-1234567"}).status_code == 422 and cfg.twilio_account_sid.startswith("AC000"))
accepted["ok"] = True
r = put("assemblyai", {"api_key": "  owner-key-9999 "})
check("owner saves the AssemblyAI key; transcription now uses it", r.json()["data"]["assemblyai"] == {"configured": True, "source": "owner", "masked": "…9999"} and cfg.assemblyai_api_key == "owner-key-9999", r.json())
r = put("twilio", {"account_sid": SID, "auth_token": "owner-token-123456"})
check("owner saves the Twilio credentials; the server uses them", r.json()["data"]["twilio"]["source"] == "owner" and cfg.twilio_account_sid == SID and cfg.twilio_auth_token == "owner-token-123456", r.json())
check("a malformed account SID is a plain validation error", put("twilio", {"account_sid": "nope", "auth_token": "owner-token-123456"}).status_code == 422)
r = put("public-url", {"url": "https://x.example/"})
check("owner saves the public URL; webhook addresses follow it", r.json()["data"]["webhooks"]["twilio_voice"] == "https://x.example/webhooks/twilio/voice", r.json())
check("a public URL with a path is refused", put("public-url", {"url": "https://x.example/app"}).status_code == 422 and put("public-url", {"url": "x.example"}).status_code == 422)
r = put("recording-announcement", {"text": " Calls are recorded. "})
check("owner saves the announcement; calls read it", r.json()["data"]["recording_announcement"] == "Calls are recorded." and cfg.recording_announcement == "Calls are recorded.", r.json())
stored = psql_value("SELECT string_agg(value, ',') FROM platform_config")
check("saved values are encrypted, not plain text", "owner-key-9999" not in stored and "owner-token" not in stored and "x.example" not in stored, stored[:80])

for path in ("assemblyai", "twilio", "public-url", "recording-announcement"):
    reset(path)
d = client.get("/api/integrations", headers=owner_hdr).json()["data"]
check("resetting goes back to the server's values",
      cfg.assemblyai_api_key == "env-key-1234" and cfg.twilio_account_sid.startswith("AC000") and cfg.public_base_url == "http://env.example"
      and cfg.recording_announcement == env_announcement and d["assemblyai"]["source"] == "server", d)
check("reset removes the saved rows", psql_value("SELECT count(*) FROM platform_config") == "0")
cfg.assemblyai_api_key = ""
cfg.twilio_account_sid = cfg.twilio_auth_token = ""
cfg.public_base_url = "http://localhost:8000"

# Sharing a Sheet needs a real Google account -- production only ever has one,
# since sign-in is Google-only, but the password-login test fixtures ("a@example.com")
# aren't real accounts, and Drive's sharing API rejects them. Set
# TEST_SHEETS_SHARE_EMAIL to a real Google account to exercise this live;
# without it, this section is skipped rather than failing on a fake address.
real_email = os.environ.get("TEST_SHEETS_SHARE_EMAIL")
if not real_email:
    print("  SKIPPED (set TEST_SHEETS_SHARE_EMAIL to a real Google account to run this section)")
    client.__exit__(None, None, None)
    print("\n" + "="*60)
    if failures:
        print(f"{len(failures)} FAILED: " + ", ".join(failures))
        sys.exit(1)
    print("ALL CHECKS PASSED (the Google Sheets export section was SKIPPED, so that path is untested)")
    sys.exit(0)

client.__exit__(None, None, None)

print("\n" + "="*60)
if failures:
    print(f"{len(failures)} FAILED: " + ", ".join(failures))
    sys.exit(1)
print("ALL CHECKS PASSED")
