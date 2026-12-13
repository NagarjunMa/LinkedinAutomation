"""Drop the job-search and Gmail tables that no code uses.

Job search, URL extraction and Gmail job-email parsing were removed from the application (see
docs/job-search-removal.md). These tables have no ORM model, no code reference, and no inbound
foreign key, view, policy or trigger in a clean migration of the current schema.

The upgrade refuses to drop any table that still holds rows; check first with
``python -m scripts.check_unused_tables``. It drops without CASCADE, so an unexpected dependent in
a long-lived database fails the migration instead of silently removing other objects. The
downgrade recreates the same empty tables (definitions captured from ``alembic upgrade`` of the
previous head); it cannot restore data.

Revision ID: 2026_12_13_drop_unused_tables
Revises: 2026_12_01_career_pilot
"""

from alembic import op
import sqlalchemy as sa


revision = "2026_12_13_drop_unused_tables"
down_revision = "2026_12_01_career_pilot"
branch_labels = None
depends_on = None

# Must match UNUSED_TABLES in scripts/check_unused_tables.py
# (tests/architecture/test_unused_table_list.py enforces this).
UNUSED_TABLES = (
    "email_events",
    "email_scan_history",
    "email_sync_logs",
    "processed_emails",
    "search_results",
    "user_gmail_connections",
    "user_job_preferences",
)

# Captured with pg_dump --schema-only from a clean migration of 2026_12_01_career_pilot.
RECREATE_TABLES = """
CREATE TABLE public.email_events (
    id integer NOT NULL,
    user_id character varying(100)
);
CREATE SEQUENCE public.email_events_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE public.email_events_id_seq OWNED BY public.email_events.id;
CREATE TABLE public.email_scan_history (
    id character varying NOT NULL,
    user_id character varying(100) NOT NULL,
    scan_type character varying NOT NULL,
    emails_processed integer,
    status_updates_made integer,
    urgent_emails_found integer,
    scan_started_at timestamp with time zone DEFAULT now(),
    scan_completed_at timestamp with time zone,
    errors json
);
CREATE TABLE public.email_sync_logs (
    id integer NOT NULL,
    user_id character varying(100)
);
CREATE SEQUENCE public.email_sync_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE public.email_sync_logs_id_seq OWNED BY public.email_sync_logs.id;
CREATE TABLE public.processed_emails (
    id character varying NOT NULL,
    user_id character varying(100) NOT NULL,
    job_id integer,
    email_from character varying,
    email_subject character varying,
    email_body text,
    email_type character varying,
    received_at timestamp with time zone,
    processed_at timestamp with time zone DEFAULT now(),
    status_update_applied boolean,
    parsed_data json
);
CREATE TABLE public.search_results (
    id integer NOT NULL,
    job_id integer,
    match_score double precision
);
CREATE SEQUENCE public.search_results_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE public.search_results_id_seq OWNED BY public.search_results.id;
CREATE TABLE public.user_gmail_connections (
    id integer NOT NULL,
    user_id character varying(100),
    google_user_id character varying(255),
    access_token text,
    refresh_token text,
    token_expiry timestamp without time zone
);
CREATE SEQUENCE public.user_gmail_connections_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE public.user_gmail_connections_id_seq OWNED BY public.user_gmail_connections.id;
CREATE TABLE public.user_job_preferences (
    id integer NOT NULL,
    user_id character varying(100) NOT NULL,
    preferred_locations json,
    preferred_job_types json,
    preferred_experience_levels json,
    required_keywords json,
    excluded_keywords json,
    min_salary integer,
    max_salary integer,
    email_notifications boolean,
    notification_frequency character varying(50),
    created_at timestamp without time zone,
    updated_at timestamp without time zone,
    location_radius integer,
    preferred_company_sizes json
);
CREATE SEQUENCE public.user_job_preferences_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE public.user_job_preferences_id_seq OWNED BY public.user_job_preferences.id;
ALTER TABLE ONLY public.email_events ALTER COLUMN id SET DEFAULT nextval('public.email_events_id_seq'::regclass);
ALTER TABLE ONLY public.email_sync_logs ALTER COLUMN id SET DEFAULT nextval('public.email_sync_logs_id_seq'::regclass);
ALTER TABLE ONLY public.search_results ALTER COLUMN id SET DEFAULT nextval('public.search_results_id_seq'::regclass);
ALTER TABLE ONLY public.user_gmail_connections ALTER COLUMN id SET DEFAULT nextval('public.user_gmail_connections_id_seq'::regclass);
ALTER TABLE ONLY public.user_job_preferences ALTER COLUMN id SET DEFAULT nextval('public.user_job_preferences_id_seq'::regclass);
ALTER TABLE ONLY public.email_events
    ADD CONSTRAINT email_events_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.email_scan_history
    ADD CONSTRAINT email_scan_history_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.email_sync_logs
    ADD CONSTRAINT email_sync_logs_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.processed_emails
    ADD CONSTRAINT processed_emails_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.search_results
    ADD CONSTRAINT search_results_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.user_gmail_connections
    ADD CONSTRAINT user_gmail_connections_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.user_job_preferences
    ADD CONSTRAINT user_job_preferences_pkey PRIMARY KEY (id);
CREATE INDEX ix_email_scan_history_scan_started_at ON public.email_scan_history USING btree (scan_started_at);
CREATE INDEX ix_email_scan_history_scan_type ON public.email_scan_history USING btree (scan_type);
CREATE INDEX ix_email_scan_history_user_id ON public.email_scan_history USING btree (user_id);
CREATE INDEX ix_processed_emails_email_type ON public.processed_emails USING btree (email_type);
CREATE INDEX ix_processed_emails_job_id ON public.processed_emails USING btree (job_id);
CREATE INDEX ix_processed_emails_received_at ON public.processed_emails USING btree (received_at);
CREATE INDEX ix_processed_emails_user_id ON public.processed_emails USING btree (user_id);
CREATE UNIQUE INDEX ix_user_gmail_connections_google_user_id ON public.user_gmail_connections USING btree (google_user_id);
CREATE INDEX ix_user_job_preferences_id ON public.user_job_preferences USING btree (id);
CREATE INDEX ix_user_job_preferences_user_id ON public.user_job_preferences USING btree (user_id);
ALTER TABLE ONLY public.email_scan_history
    ADD CONSTRAINT email_scan_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
ALTER TABLE ONLY public.processed_emails
    ADD CONSTRAINT processed_emails_job_id_fkey FOREIGN KEY (job_id) REFERENCES public.job_listings(id);
ALTER TABLE ONLY public.processed_emails
    ADD CONSTRAINT processed_emails_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
"""


def upgrade() -> None:
    # Fail fast instead of queueing: dropping the foreign keys also locks `users` and
    # `job_listings`, and a long wait would stall every query on those tables behind it.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("SET LOCAL statement_timeout = '60s'")
    conn = op.get_bind()
    present = [
        table for table in UNUSED_TABLES
        if conn.execute(sa.text("SELECT to_regclass(:name)"), {"name": f"public.{table}"}).scalar() is not None
    ]
    # Block concurrent writers between the emptiness check and the drop.
    for table in present:
        op.execute(f'LOCK TABLE public."{table}" IN ACCESS EXCLUSIVE MODE')
    holding = [
        table for table in present
        if conn.execute(sa.text(f'SELECT EXISTS (SELECT 1 FROM public."{table}")')).scalar()
    ]
    if holding:
        raise RuntimeError(
            "Refusing to drop tables that still hold rows: "
            + ", ".join(holding)
            + ". Run `python -m scripts.check_unused_tables` and resolve them first."
        )
    for table in present:
        op.execute(f'DROP TABLE public."{table}"')


def downgrade() -> None:
    op.execute(RECREATE_TABLES)
    # The originals had no row-level security. Enable it so recreated tables (one held OAuth
    # tokens) are not readable through Supabase's default anon/authenticated grants.
    for table in UNUSED_TABLES:
        op.execute(f'ALTER TABLE public."{table}" ENABLE ROW LEVEL SECURITY')
