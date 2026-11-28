"""Persist encrypted, owner-scoped career preparation versions."""

from alembic import op

revision = "2026_11_28_career_preparation"
down_revision = "2026_11_26_resume_review"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        SET LOCAL lock_timeout = '5s';
        CREATE TABLE public.career_preparation_versions (
            user_id varchar(100) NOT NULL,
            target_id varchar(36) NOT NULL,
            evaluation_id varchar NOT NULL REFERENCES public.jd_evaluations(id) ON DELETE CASCADE,
            version integer NOT NULL CHECK (version >= 1),
            request_id uuid NOT NULL,
            ciphertext text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            reviewed_at timestamptz,
            PRIMARY KEY (user_id, target_id, evaluation_id, version),
            UNIQUE (user_id, target_id, evaluation_id, request_id),
            FOREIGN KEY (user_id, target_id) REFERENCES public.career_targets ON DELETE CASCADE
        );
        CREATE INDEX ix_career_preparation_evaluation ON public.career_preparation_versions (evaluation_id);
        CREATE TRIGGER prevent_career_preparation_edit BEFORE UPDATE ON public.career_preparation_versions
        FOR EACH ROW WHEN (
            OLD.reviewed_at IS NOT NULL OR NEW.reviewed_at IS NULL OR
            ROW(OLD.user_id, OLD.target_id, OLD.evaluation_id, OLD.version, OLD.request_id, OLD.ciphertext, OLD.created_at)
            IS DISTINCT FROM
            ROW(NEW.user_id, NEW.target_id, NEW.evaluation_id, NEW.version, NEW.request_id, NEW.ciphertext, NEW.created_at)
        )
        EXECUTE FUNCTION public.prevent_career_evidence_edit();
        ALTER TABLE public.career_preparation_versions ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON TABLE public.career_preparation_versions FROM PUBLIC;
        DO $$ DECLARE api_role record;
        BEGIN
            FOR api_role IN SELECT oid, rolname FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role')
            LOOP
                EXECUTE format('REVOKE ALL ON TABLE public.career_preparation_versions FROM %I', api_role.rolname);
                IF EXISTS (
                    SELECT FROM pg_class AS c
                    CROSS JOIN LATERAL aclexplode(c.relacl) AS acl
                    WHERE c.oid = 'public.career_preparation_versions'::regclass
                    AND CASE WHEN acl.grantee = 0 THEN true
                             ELSE pg_has_role(api_role.oid, acl.grantee, 'USAGE') END
                ) THEN
                    RAISE EXCEPTION 'Effective API role grant remains on career preparation versions';
                END IF;
            END LOOP;
        END $$;
    """)


def downgrade() -> None:
    op.execute("""
        SET LOCAL lock_timeout = '5s';
        LOCK TABLE public.career_preparation_versions IN ACCESS EXCLUSIVE MODE;
        DO $$ BEGIN
            IF current_setting('transaction_isolation') <> 'read committed' THEN
                RAISE EXCEPTION 'Career preparation downgrade requires READ COMMITTED';
            END IF;
            IF EXISTS (SELECT FROM public.career_preparation_versions) THEN
                RAISE EXCEPTION 'Preserve saved career preparation versions before downgrading';
            END IF;
        END $$;
        DROP TABLE public.career_preparation_versions;
    """)
