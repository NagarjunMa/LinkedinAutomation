"""Detect unfilled placeholder tokens such as ``[X%]`` in a resume document."""

import re

from app.schemas.resume_v2 import ResumeDocumentJSON

# Shapes the rewriter emits: [X%], [N users], [$Y revenue]. A single capital letter (optionally after $)
# opens the token, so ordinary brackets such as [Remote], [open source] or arr[0] are left alone.
_TOKEN = re.compile(r"\[\$?[A-Z](?![A-Za-z])[^\[\]]*\]")


def find_unfilled(doc: ResumeDocumentJSON) -> list[str]:
    """Return distinct placeholder tokens in the summary and bullets, in document order."""
    texts = [doc.summary or ""]
    texts += [b.text for job in doc.experience for b in job.bullets]
    texts += [b.text for project in doc.projects for b in project.bullets]
    return list(dict.fromkeys(token for text in texts for token in _TOKEN.findall(text)))


def require_no_unfilled(doc: ResumeDocumentJSON) -> None:
    """Raise InvalidOperationError listing the tokens when the document still has any."""
    from app.application.errors import InvalidOperationError

    tokens = find_unfilled(doc)
    if tokens:
        raise InvalidOperationError(
            "Fill in these placeholders before downloading: " + ", ".join(tokens)
        )
