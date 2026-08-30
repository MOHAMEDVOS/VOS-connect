"""Create a tenant, an admin user, and optional demo data.

    python scripts/seed.py --tenant "RESVA" --email you@example.com --password ... [--demo]

Safe to re-run: the tenant and user are upserted rather than duplicated.
"""
import argparse, asyncio, os, random, sys
from datetime import UTC, datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import asyncpg
from app.config import get_settings
from app.services.security import hash_password


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tenant", default="RESVA")
    ap.add_argument("--slug", default="resva")
    ap.add_argument("--email", required=True)
    ap.add_argument("--password", required=True)
    ap.add_argument("--demo", action="store_true", help="add sample campaigns and leads")
    ap.add_argument("--sample", action="store_true",
                    help="add exactly one campaign, number, and lead to try the app with")
    args = ap.parse_args()

    conn = await asyncpg.connect(get_settings().database_url)
    try:
        tenant_id = await conn.fetchval(
            """
            INSERT INTO tenants (name, slug) VALUES ($1, $2)
            ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """,
            args.tenant, args.slug,
        )
        await conn.execute("SELECT set_config('app.tenant_id', $1, false)", str(tenant_id))
        await conn.execute(
            """
            INSERT INTO users (tenant_id, email, password_hash, role)
            VALUES ($1, $2::citext, $3, 'owner')
            ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
            """,
            tenant_id, args.email, hash_password(args.password),
        )
        print(f"tenant {args.tenant} ({tenant_id})\nowner  {args.email}")

        if args.demo:
            await _demo(conn, tenant_id)
            print("demo campaigns and leads created")
        if args.sample:
            await _sample(conn, tenant_id)
            print("one sample campaign, number, and lead created")
    finally:
        await conn.close()


async def _demo(conn: asyncpg.Connection, tenant_id) -> None:
    rng = random.Random(42)          # deterministic, so the demo looks the same each run
    now = datetime.now(UTC)
    plan = [
        ("Spring Mailer — Maricopa County", "AZ absentee owners", 4200, 0.031, "+16025550100"),
        ("Q3 Probate List — Phoenix",       "Probate 2026 Q2",    1150, 0.058, "+16025550101"),
        ("High Equity — Scottsdale",        "High equity 60%+",   2800, 0.019, "+16025550102"),
    ]
    for i, (name, list_name, mailed, rate, number) in enumerate(plan):
        campaign_id = await conn.fetchval(
            """
            INSERT INTO campaigns (tenant_id, name, list_name, mailed_at, mailed_count)
            VALUES ($1,$2,$3,$4,$5) RETURNING id
            """,
            tenant_id, name, list_name, (now - timedelta(days=45 - i * 12)).date(), mailed,
        )
        number_id = await conn.fetchval(
            """
            INSERT INTO tracking_numbers (tenant_id, campaign_id, name, phone_e164,
                                          destination_e164, whisper_message)
            VALUES ($1,$2,$3,$4,'+16025559999',$5)
            ON CONFLICT (phone_e164) DO UPDATE SET campaign_id = EXCLUDED.campaign_id
            RETURNING id
            """,
            tenant_id, campaign_id, f"{name} tracking", number, f"Call from {list_name}",
        )

        for n in range(int(mailed * rate)):
            phone = f"+1602{rng.randint(5550200, 5559998)}"
            when = now - timedelta(days=rng.randint(1, 40), hours=rng.randint(0, 23))
            status = rng.choices(
                ["new", "qualified", "converted", "lost"], weights=[45, 25, 12, 18]
            )[0]
            lead_id = await conn.fetchval(
                """
                INSERT INTO leads (tenant_id, campaign_id, phone_e164,
                                   first_contact_at, last_contact_at, status)
                VALUES ($1,$2,$3,$4,$4,$5)
                ON CONFLICT (campaign_id, phone_e164) DO NOTHING RETURNING id
                """,
                tenant_id, campaign_id, phone, when, status,
            )
            if lead_id is None:
                continue

            is_call = rng.random() < 0.62
            await conn.execute(
                """
                INSERT INTO contacts (tenant_id, lead_id, campaign_id, tracking_number_id,
                                      kind, direction,
                                      occurred_at, duration_seconds, recording_url,
                                      was_answered, body, provider, provider_event_id)
                VALUES ($1,$2,$3,$11,$4,'inbound',$5,$6,$7,$8,$9,'twilio',$10)
                """,
                tenant_id, lead_id, campaign_id,
                "call" if is_call else "sms", when,
                rng.randint(25, 380) if is_call else None,
                "https://example.invalid/recording.mp3" if is_call else None,
                rng.random() < 0.8 if is_call else None,
                None if is_call else rng.choice([
                    "Yes I'm interested, what's the offer?",
                    "How did you get my number?",
                    "Call me after 5pm please",
                    "What would you pay for the house on Elm?",
                ]),
                f"seed_{campaign_id}_{n}",
                number_id,
            )


async def _sample(conn: asyncpg.Connection, tenant_id) -> None:
    """One of everything, so the app can be tried without wading through noise."""
    now = datetime.now(UTC)

    campaign_id = await conn.fetchval(
        """
        INSERT INTO campaigns (tenant_id, name, list_name, mailed_at, mailed_count)
        VALUES ($1, 'Test Campaign', 'Sample list', $2, 500)
        RETURNING id
        """,
        tenant_id, (now - timedelta(days=7)).date(),
    )
    number_id = await conn.fetchval(
        """
        INSERT INTO tracking_numbers (tenant_id, campaign_id, name, phone_e164,
                                      destination_e164, whisper_message)
        VALUES ($1, $2, 'Test tracking number', '+16025550123', '+16025559999',
                'Call from the Test Campaign')
        ON CONFLICT (phone_e164) DO UPDATE SET campaign_id = EXCLUDED.campaign_id
        RETURNING id
        """,
        tenant_id, campaign_id,
    )

    called_at = now - timedelta(hours=3)
    texted_at = now - timedelta(hours=1)
    lead_id = await conn.fetchval(
        """
        INSERT INTO leads (tenant_id, campaign_id, phone_e164,
                           first_contact_at, last_contact_at)
        VALUES ($1, $2, '+16025557788', $3, $4)
        RETURNING id
        """,
        tenant_id, campaign_id, called_at, texted_at,
    )

    # A call then a text from the same person -- one lead, two contacts, which is
    # the distinction worth seeing on screen.
    await conn.execute(
        """
        INSERT INTO contacts (tenant_id, lead_id, campaign_id, tracking_number_id,
                              kind, direction, occurred_at, duration_seconds,
                              was_answered, body, provider, provider_event_id)
        VALUES
          ($1,$2,$3,$4,'call','inbound',$5,148,true,NULL,'sample','sample_call_1'),
          ($1,$2,$3,$4,'sms','inbound',$6,NULL,NULL,
           'Hi, I got your letter about my house on Elm St. What are you offering?',
           'sample','sample_sms_1')
        """,
        tenant_id, lead_id, campaign_id, number_id, called_at, texted_at,
    )


if __name__ == "__main__":
    asyncio.run(main())
