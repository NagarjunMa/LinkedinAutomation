"""Add private, versioned Career Coach pilot consent and feedback."""

from alembic import op

revision = "2026_12_01_career_pilot"
down_revision = "2026_11_29_app_submissions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        SET LOCAL lock_timeout = '5s';
        CREATE TABLE public.career_pilot (
            user_id varchar(100) PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
            revision uuid NOT NULL,
            notice_version varchar(32),
            consented_at timestamptz,
            reason varchar(32),
            CONSTRAINT ck_career_pilot_consent CHECK (
                (notice_version IS NULL) = (consented_at IS NULL) AND (reason IS NULL OR consented_at IS NOT NULL)
            ),
            CONSTRAINT ck_career_pilot_reason CHECK (
                reason IN ('already_answered', 'incorrect_assumption', 'irrelevant_to_target', 'too_vague',
                           'too_personal', 'repeated_question', 'candidate_does_not_know', 'inaccurate_evidence',
                           'poorly_worded_question')
            )
        );
        ALTER TABLE public.career_pilot ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON TABLE public.career_pilot FROM PUBLIC;
        DO $$ DECLARE api_role record;
        BEGIN
            FOR api_role IN SELECT oid, rolname FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role')
            LOOP
                EXECUTE format('REVOKE ALL ON TABLE public.career_pilot FROM %I', api_role.rolname);
                IF has_table_privilege(
                    api_role.oid, 'public.career_pilot'::regclass,
                    'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
                ) OR has_any_column_privilege(
                    api_role.oid, 'public.career_pilot'::regclass, 'SELECT, INSERT, UPDATE, REFERENCES'
                ) OR EXISTS (
                    SELECT FROM pg_class AS c
                    CROSS JOIN LATERAL aclexplode(c.relacl) AS acl
                    WHERE c.oid = 'public.career_pilot'::regclass
                    AND CASE WHEN acl.grantee = 0 THEN true
                             ELSE pg_has_role(api_role.oid, acl.grantee, 'USAGE') END
                ) THEN
                    RAISE EXCEPTION 'Effective API role grant remains on career pilot';
                END IF;
            END LOOP;
        END $$;
    """)


def downgrade() -> None:
    op.execute("""
        SET LOCAL lock_timeout = '5s';
        SET LOCAL row_security = off;
        LOCK TABLE public.career_pilot IN ACCESS EXCLUSIVE MODE;
        DO $$ BEGIN
            IF current_setting('transaction_isolation') <> 'read committed' THEN
                RAISE EXCEPTION 'Career pilot downgrade requires READ COMMITTED';
            END IF;
            IF EXISTS (SELECT FROM public.career_pilot) THEN
                RAISE EXCEPTION 'Preserve Career pilot participation before downgrading';
            END IF;
        END $$;
        DROP TABLE public.career_pilot;
    """)
