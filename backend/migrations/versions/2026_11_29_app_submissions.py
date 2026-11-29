"""Store private, immutable application submission references."""

from alembic import op

revision = "2026_11_29_app_submissions"
down_revision = "2026_11_29_career_source_import"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        SET LOCAL lock_timeout = '5s';
        CREATE UNIQUE INDEX uq_job_applications_owner_id ON public.job_applications (user_id, id);
        CREATE TABLE public.application_submissions (
            user_id varchar(100) NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
            application_id integer NOT NULL,
            ciphertext text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (user_id, application_id),
            FOREIGN KEY (user_id, application_id) REFERENCES public.job_applications(user_id, id) ON DELETE CASCADE
        );
        CREATE TRIGGER prevent_application_submission_edit BEFORE UPDATE ON public.application_submissions
        FOR EACH ROW EXECUTE FUNCTION public.prevent_career_evidence_edit();
        ALTER TABLE public.application_submissions ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON TABLE public.application_submissions FROM PUBLIC;
        DO $$ DECLARE api_role record;
        BEGIN
            FOR api_role IN SELECT oid, rolname FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role')
            LOOP
                EXECUTE format('REVOKE ALL ON TABLE public.application_submissions FROM %I', api_role.rolname);
                IF EXISTS (
                    SELECT FROM pg_class AS c
                    CROSS JOIN LATERAL aclexplode(c.relacl) AS acl
                    WHERE c.oid = 'public.application_submissions'::regclass
                    AND CASE WHEN acl.grantee = 0 THEN true
                             ELSE pg_has_role(api_role.oid, acl.grantee, 'USAGE') END
                ) THEN
                    RAISE EXCEPTION 'Effective API role grant remains on application submissions';
                END IF;
            END LOOP;
        END $$;
    """)


def downgrade() -> None:
    op.execute("""
        SET LOCAL lock_timeout = '5s';
        LOCK TABLE public.job_applications, public.application_submissions IN ACCESS EXCLUSIVE MODE;
        DO $$ BEGIN
            IF current_setting('transaction_isolation') <> 'read committed' THEN
                RAISE EXCEPTION 'Application submissions downgrade requires READ COMMITTED';
            END IF;
            IF EXISTS (SELECT FROM public.application_submissions) THEN
                RAISE EXCEPTION 'Preserve saved application submissions before downgrading';
            END IF;
        END $$;
        DROP TABLE public.application_submissions;
        DROP INDEX public.uq_job_applications_owner_id;
    """)
