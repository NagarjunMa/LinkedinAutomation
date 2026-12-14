"""Pure validation and naming helpers shared by PDF workflows."""

import re


_SAFE_CHARS = re.compile(r"[^a-zA-Z0-9._-]")


def sanitize_export_filename(name: str | None, ext: str = "pdf") -> str:
    """Return a header-safe filename that always ends in ``.<ext>``."""
    suffix = f".{ext}"
    if not name:
        return f"resume{suffix}"
    filename = name.replace("\\", "/").split("/")[-1]
    filename = re.sub(r"[\x00-\x1f]", "", filename)
    filename = _SAFE_CHARS.sub("-", filename).strip("-")
    for known in (".pdf", ".docx"):
        if filename.lower().endswith(known) and known != suffix:
            filename = filename[: -len(known)]
    if not filename or filename.lower() == ext:
        filename = "resume"
    return filename if filename.lower().endswith(suffix) else filename + suffix


def parse_template_id(template_id: str) -> tuple[str, str]:
    parts = template_id.replace("/", "-").split("-")
    if len(parts) != 2:
        raise ValueError(f"Invalid template_id: {template_id}")
    country, role = parts[0].upper(), parts[1].lower()
    if country not in ("US", "IN") or role not in ("swe", "ds", "pm"):
        raise ValueError(f"Invalid template_id: {template_id}")
    return country, role


def slugify_filename_part(text: str) -> str:
    slug = re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", text.lower())).strip("-")
    slug = (slug or "user")[:100].strip("-")
    return slug or "user"
