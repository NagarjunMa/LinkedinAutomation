"""Store encrypted legacy sources and private import receipts."""

from alembic import op
import sqlalchemy as sa

revision = "2026_11_29_career_source_import"
down_revision = "2026_11_28_career_preparation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("career_sources", sa.Column("import_ciphertext", sa.Text(), nullable=True), schema="public")
    op.create_check_constraint(
        "ck_career_import_encrypted_only", "career_sources",
        "import_ciphertext IS NULL OR content = ''", schema="public",
    )
    op.execute("""
        CREATE TABLE public.career_source_import_receipts (
            user_id varchar(100) NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
            origin_id varchar(36) NOT NULL,
            source_id varchar(36) NOT NULL,
            source_version integer NOT NULL CONSTRAINT ck_career_import_receipts_version CHECK (source_version >= 1),
            resume_document_id varchar,
            PRIMARY KEY (user_id, origin_id),
            CONSTRAINT fk_career_import_receipts_owned_resume
                FOREIGN KEY (user_id, resume_document_id)
                REFERENCES public.resume_documents(user_id, id) ON DELETE CASCADE
        );
        CREATE INDEX ix_career_import_receipts_resume
            ON public.career_source_import_receipts (user_id, resume_document_id);
        ALTER TABLE public.career_source_import_receipts ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON TABLE public.career_source_import_receipts FROM PUBLIC;
        DO $$ DECLARE api_role record;
        BEGIN
            FOR api_role IN SELECT oid, rolname FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role')
            LOOP
                EXECUTE format('REVOKE ALL ON TABLE public.career_source_import_receipts FROM %I', api_role.rolname);
                IF EXISTS (
                    SELECT FROM pg_class AS c
                    CROSS JOIN LATERAL aclexplode(c.relacl) AS acl
                    WHERE c.oid = 'public.career_source_import_receipts'::regclass
                    AND CASE WHEN acl.grantee = 0 THEN true
                             ELSE pg_has_role(api_role.oid, acl.grantee, 'USAGE') END
                ) THEN
                    RAISE EXCEPTION 'Effective API role grant remains on career source import receipts';
                END IF;
            END LOOP;
        END $$;
    """)


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("LOCK TABLE public.career_sources, public.career_source_import_receipts IN ACCESS EXCLUSIVE MODE")
    op.execute("""
        DO $$
        BEGIN
            IF current_setting('transaction_isolation') <> 'read committed' THEN
                RAISE EXCEPTION 'Career source import downgrade requires READ COMMITTED';
            END IF;
            IF EXISTS (SELECT FROM public.career_source_import_receipts)
                OR EXISTS (SELECT FROM public.career_sources WHERE import_ciphertext IS NOT NULL) THEN
                RAISE EXCEPTION 'Career source imports must be preserved before downgrading';
            END IF;
        END $$;
    """)
    op.drop_table("career_source_import_receipts", schema="public")
    op.drop_constraint("ck_career_import_encrypted_only", "career_sources", type_="check", schema="public")
    op.drop_column("career_sources", "import_ciphertext", schema="public")
